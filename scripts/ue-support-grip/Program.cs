// Usage: dotnet run --project scripts/ue-support-grip -- /path/to/TwoHandSwordAnimV3 scripts/v3-support-grip.json
using System.Numerics;
using System.Text;
using System.Text.Json;
using UAssetAPI;
using UAssetAPI.ExportTypes;
using UAssetAPI.PropertyTypes.Objects;
using UAssetAPI.PropertyTypes.Structs;
using UAssetAPI.UnrealTypes;

if (args.Length != 2) throw new ArgumentException("Expected Unreal project directory and output JSON path.");
var package = Path.Combine(args[0], "Content", "TwoHandedSwordAnimationV3");
var skeletonFile = Directory.GetFiles(package, "SK_Mannequin.uasset", SearchOption.AllDirectories).Single();
var skeleton = new UAsset(skeletonFile, EngineVersion.VER_UE5_5);
var exports = skeleton.Exports.OfType<NormalExport>().ToArray();
var bones = ReadBones(exports.Single(e => e.ObjectName.ToString() == "SK_Mannequin").Extras);
var indices = bones.Select((b, i) => (b.Name, i)).ToDictionary(x => x.Name, x => x.i);
var weapon = exports.Single(e => (e["SocketName"] as NamePropertyData)?.Value.ToString() == "Weapon");
if (((NamePropertyData)weapon["BoneName"]).Value.ToString() != "hand_r")
    throw new InvalidDataException("The expected right-hand socket is missing.");
var location = ((VectorPropertyData)((StructPropertyData)weapon["RelativeLocation"]).Value[0]).Value;
var scale = ((VectorPropertyData)((StructPropertyData)weapon["RelativeScale"]).Value[0]).Value;
var rotation = ((RotatorPropertyData)((StructPropertyData)weapon["RelativeRotation"]).Value[0]).Value;
var socket = new Pose(new(location.XFloat, location.YFloat, location.ZFloat),
    UnrealRotation(rotation.RollFloat, rotation.PitchFloat, rotation.YawFloat));
// SM_Sword's origin is at its tip. The mesh's guard is at Z=72 and its pommel ends at Z=100.
var guard = socket.Point(new(-0.055f * scale.XFloat, -0.055f * scale.YFloat, 72 * scale.ZFloat));
var towardPommel = Vector3.Transform(Vector3.UnitZ, socket.Rotation);
var supportJoints = (from finger in new[] { "index", "middle", "ring" }
                     from joint in new[] { "01", "02", "03" }
                     select indices[$"{finger}_{joint}_l"]).ToArray();
var rightHand = indices["hand_r"];
var needed = new SortedSet<int>();
foreach (var joint in supportJoints.Append(rightHand))
    for (var i = joint; i >= 0 && needed.Add(i); i = bones[i].Parent) { }

var clips = new SortedDictionary<string, float[]>(StringComparer.Ordinal);
foreach (var mode in new[] { "IP", "RM" })
{
    var suffix = $"_{mode}";
    foreach (var file in Directory.GetFiles(Path.Combine(package, "Animation", mode), "*.uasset"))
    {
        var asset = new UAsset(file, EngineVersion.VER_UE5_5);
        var name = Path.GetFileNameWithoutExtension(file);
        var animation = asset.Exports.OfType<NormalExport>().Single(e => e.ObjectName.ToString() == name);
        var section = asset.Exports.OfType<NormalExport>().Single(e => e.ObjectName.ToString().StartsWith("MovieSceneControlRigParameterSection"));
        var channels = new FMovieSceneFloatChannel[bones.Length, 6];
        var transforms = (ArrayPropertyData)section["TransformParameterNamesAndCurves"];
        foreach (var row in transforms.Value.Cast<StructPropertyData>())
        {
            var parameter = ((NamePropertyData)row["ParameterName"]).Value.ToString();
            if (!parameter.EndsWith("_CONTROL") || !indices.TryGetValue(parameter[..^8], out var joint) || !needed.Contains(joint)) continue;
            foreach (var property in row.Value.OfType<StructPropertyData>())
            {
                var field = property.Name.ToString();
                if (field != "Translation" && field != "Rotation") continue;
                var channel = ((MovieSceneFloatChannelPropertyData)property.Value[0]).Value;
                channels[joint, (field == "Rotation" ? 3 : 0) + property.ArrayIndex] = channel;
            }
        }
        var frames = 1 + (int)Math.Round(30 * ((FloatPropertyData)animation["SequenceLength"]).Value);
        var samples = new float[2 * frames];
        var world = new Pose[bones.Length];
        for (var frame = 0; frame < frames; frame++)
        {
            foreach (var i in needed)
            {
                var pose = bones[i].Rest;
                if (channels[i, 0] != null)
                {
                    float Axis(int k) => Evaluate(channels[i, k], frame);
                    pose = new(new(Axis(0), Axis(1), Axis(2)), UnrealRotation(Axis(3), Axis(4), Axis(5)));
                }
                world[i] = bones[i].Parent < 0 ? pose : world[bones[i].Parent].Child(pose);
            }
            // The three curled finger chains approximate the material side of the left palm.
            var palm = Vector3.Zero;
            for (var j = 0; j < supportJoints.Length; j++)
                palm += world[supportJoints[j]].Position * ((j % 3 == 1 ? 2f : 1f) / 12f);
            var hand = world[rightHand];
            var relative = Vector3.Transform(palm - hand.Position, Quaternion.Inverse(hand.Rotation)) - guard;
            var distance = Vector3.Dot(relative, towardPommel);
            // Measure against the finite handle; an open hand alongside the blade is not a grip.
            var onHandle = Math.Clamp(distance, 4, 34);
            var gap = (relative - onHandle * towardPommel).Length();
            // Authored closed fingers sit approximately 1–2 cm off the centerline.
            var release = Math.Clamp((gap - 3) / 5, 0, 1);
            var weight = 1 - release * release * (3 - 2 * release);
            samples[2 * frame] = MathF.Round(onHandle, 1);
            samples[2 * frame + 1] = MathF.Round(weight, 3);
        }
        const string prefix = "AS_TwoHandedSwordAnimV3_";
        if (!name.StartsWith(prefix) || !name.EndsWith(suffix)) throw new InvalidDataException(name);
        clips.Add($"{mode}/{name[prefix.Length..^suffix.Length]}", samples);
    }
}
var json = JsonSerializer.Serialize(new { format = "endless-descent-support-grip-v1", fps = 30, clips });
File.WriteAllText(args[1], json + "\n");
Console.WriteLine($"Wrote {clips.Count} contact profiles.");

static Quaternion UnrealRotation(float roll, float pitch, float yaw)
{
    const float degrees = MathF.PI / 180;
    return Quaternion.CreateFromAxisAngle(Vector3.UnitZ, yaw * degrees)
        * Quaternion.CreateFromAxisAngle(Vector3.UnitY, -pitch * degrees)
        * Quaternion.CreateFromAxisAngle(Vector3.UnitX, -roll * degrees);
}

static float Evaluate(FMovieSceneFloatChannel channel, int frame)
{
    if (channel.Times.Length == 0) return channel.DefaultValue;
    var tick = frame * (channel.TickResolution.Numerator / (30f * channel.TickResolution.Denominator));
    if (tick <= channel.Times[0].Value) return channel.Values[0].Value;
    if (tick >= channel.Times[^1].Value) return channel.Values[^1].Value;
    // Baking normally writes one control value per integer frame.
    var i = Math.Min(frame, channel.Times.Length - 2);
    while (i > 0 && channel.Times[i].Value > tick) i--;
    while (channel.Times[i + 1].Value < tick) i++;
    var mix = (tick - channel.Times[i].Value) / (channel.Times[i + 1].Value - channel.Times[i].Value);
    return channel.Values[i].Value + mix * (channel.Values[i + 1].Value - channel.Values[i].Value);
}

static Bone[] ReadBones(byte[] extra)
{
    // The UE5 editor FReferenceSkeleton stores raw bone names/parents followed by double-precision rest transforms.
    using var reader = new BinaryReader(new MemoryStream(extra));
    var count = reader.ReadInt32();
    var bones = new Bone[count];
    for (var i = 0; i < count; i++)
    {
        reader.ReadInt64(); // serialized FName
        var parent = reader.ReadInt32();
        var length = reader.ReadInt32();
        var name = Encoding.UTF8.GetString(reader.ReadBytes(length)).TrimEnd('\0');
        bones[i] = new(name, parent, default);
    }
    if (reader.ReadInt32() != count) throw new InvalidDataException("Missing reference transforms.");
    float Next() => (float)reader.ReadDouble();
    for (var i = 0; i < count; i++)
    {
        var rotation = new Quaternion(Next(), Next(), Next(), Next());
        var position = new Vector3(Next(), Next(), Next());
        reader.ReadBytes(24); // immutable mannequin reference scales are (1,1,1)
        bones[i] = bones[i] with { Rest = new Pose(position, rotation) };
    }
    return bones;
}

record struct Bone(string Name, int Parent, Pose Rest);
record struct Pose(Vector3 Position, Quaternion Rotation)
{
    public Vector3 Point(Vector3 p) => Position + Vector3.Transform(p, Rotation);
    public Pose Child(Pose local) => new(Point(local.Position), Rotation * local.Rotation);
}
