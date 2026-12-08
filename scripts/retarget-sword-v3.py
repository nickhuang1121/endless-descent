"""Bake the licensed Mixamo motions onto the game's existing knight rig locally."""

import argparse
import json
import math
import struct
import sys
from pathlib import Path

import bpy
from mathutils import Quaternion, Vector


FPS = 30
SOURCE_PREFIX = "AS_TwoHandedSwordAnimV3_"
GLTF_AXES = Quaternion((1, 0, 0), -math.pi / 2)


def quaternion(xyzw):
    x, y, z, w = xyzw
    return Quaternion((w, x, y, z))


def read_rig(path):
    with path.open("rb") as stream:
        magic, version, _, json_length, chunk_type = struct.unpack("<5I", stream.read(20))
        if (magic, version, chunk_type) != (0x46546C67, 2, 0x4E4F534A):
            raise ValueError("Expected a glTF 2.0 knight GLB")
        document = json.loads(stream.read(json_length))
    nodes = document["nodes"]
    joints = set(document["skins"][0]["joints"])
    by_name = {node["name"]: node for node in nodes}
    rest_rotations = {}
    parents = {}

    def read_bone(index, parent, parent_rotation):
        node = nodes[index]
        name = node["name"]
        parents[name] = parent
        rotation = parent_rotation @ quaternion(node.get("rotation", (0, 0, 0, 1)))
        rest_rotations[name] = rotation
        for child in node.get("children", []):
            if child in joints:
                read_bone(child, name, rotation)

    hips = next(index for index in joints if nodes[index]["name"] == "Hips")
    read_bone(hips, None, Quaternion())
    scale = by_name["root"]["scale"][0]
    offsets = {nodes[i]["name"]: Vector(nodes[i]["translation"]) * scale for i in joints}
    return rest_rotations, parents, Vector(nodes[hips]["translation"]), scale, offsets


def retarget_leg(side, bones, rotations, offsets, source_to_world, hips_offset_m):
    thigh, calf, ankle, ball = (side + name for name in ("UpLeg", "Leg", "Foot", "ToeBase"))
    # The knight is wider through the hips than Mixamo, with shorter thighs and
    # larger boots. Carry the ball of the foot to its authored position while
    # retaining the original ankle and toe rotations for the heel-to-toe roll.
    source_hips = bones["Hips"].head

    def source_offset(name):
        return source_to_world @ (bones[name].head - source_hips)

    hip = hips_offset_m + rotations["Hips"] @ offsets[thigh]
    goal = source_offset(ball) - rotations[ankle] @ offsets[ball] - hip
    reach = goal.length
    if reach < 1e-6:
        return
    axis = goal / reach
    thigh_len = offsets[calf].length
    calf_len = offsets[ankle].length
    distance = min(max(reach, abs(thigh_len - calf_len) + 1e-6), thigh_len + calf_len - 1e-6)
    along = (distance**2 + thigh_len**2 - calf_len**2) / (2 * distance)
    radial = math.sqrt(max(0, thigh_len**2 - along**2))
    # Use the bend plane of the authored knee rather than a fixed global pole,
    # so each leg can turn with its own foot, including kicks and airborne rolls.
    source_thigh = source_offset(thigh)
    src_axis = (source_offset(ankle) - source_thigh).normalized()
    src_knee = source_offset(calf) - source_thigh
    bend = src_knee - src_axis * src_knee.dot(src_axis)
    if bend.length < 1e-6:
        bend = rotations[thigh] @ Vector((0, 0, 1))
        bend -= src_axis * bend.dot(src_axis)
    pole = src_axis.rotation_difference(axis) @ bend.normalized()
    knee = axis * along + pole * radial
    for parent, child, direction in ((thigh, calf, knee), (calf, ankle, axis * distance - knee)):
        segment = rotations[parent] @ offsets[child]
        rotations[parent] = segment.rotation_difference(direction) @ rotations[parent]


def source_samples(source, mode, name, rig=None, contacts=None, remove_roll_travel=False, preview_in_place=False):
    path = source / mode / f"{SOURCE_PREFIX}{name}_{mode}.FBX"
    if not path.is_file():
        raise FileNotFoundError(path)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(path), use_anim=True)
    scene = bpy.context.scene
    armature = next(obj for obj in scene.objects if obj.type == "ARMATURE")
    bones = armature.pose.bones
    start, end = armature.animation_data.action.frame_range
    scene.frame_set(round(start))
    roots = []
    poses = []
    sample_rate = scene.render.fps / scene.render.fps_base
    count = round((end - start) * FPS / sample_rate) + 1

    if rig is not None:
        rest_rotations, parents, rest_hips, scale, offsets = rig
        source_basis = GLTF_AXES @ armature.matrix_world.to_quaternion()
        correction = {
            name: (source_basis @ bones[name].bone.matrix_local.to_quaternion()).inverted()
            @ target_rest
            for name, target_rest in rest_rotations.items()
        }
        source_rest_hips = GLTF_AXES @ (
            armature.matrix_world.to_3x3() @ bones["Hips"].bone.head_local
        )
        hips_offset = rest_hips - source_rest_hips / scale

    for sample_index in range(count):
        frame = min(start + sample_index * sample_rate / FPS, end)
        scene.frame_set(math.floor(frame), subframe=frame % 1)
        world = armature.matrix_world
        roots.append(GLTF_AXES @ world.translation)
        if rig is None:
            continue
        rotations = {
            name: (GLTF_AXES @ world.to_quaternion() @ bones[name].matrix.to_quaternion()) @ axis
            for name, axis in correction.items()
        }
        source_to_world = GLTF_AXES.to_matrix() @ world.to_3x3()
        for side in ("Left", "Right"):
            retarget_leg(side, bones, rotations, offsets, source_to_world, hips_offset * scale)
        hips = GLTF_AXES @ (world @ bones["Hips"].head)
        if preview_in_place:
            hips.x -= roots[-1].x
            hips.z -= roots[-1].z
        poses.append((hips, rotations))

    if rig is None:
        return roots

    if remove_roll_travel:
        # The source roll turns around in midair. Undo that heading change
        # during the airborne section so the knight lands facing the route.
        finishing_turn = poses[0][1]["Hips"] @ poses[-1][1]["Hips"].inverted()
        turn = Quaternion((finishing_turn.w, 0, finishing_turn.y, 0)).normalized()
        for index, (hips, rotations) in enumerate(poses):
            phase = min(1, max(0, (index - 3) / 13))
            heading = Quaternion().slerp(turn, phase * phase * (3 - 2 * phase))
            local_hips = heading @ (hips - roots[index])
            local_hips.x += roots[0].x
            local_hips.z += roots[0].z
            poses[index] = (local_hips, {name: heading @ q for name, q in rotations.items()})

    frames = []
    contact = contacts[f"{mode}/{name}"]
    if len(contact) not in (2 * len(poses), 2 * (len(poses) - 1)) or not contact:
        raise ValueError(f"Contact samples do not match the FBX timeline: {mode}/{name}")
    for index, (hips, rotations) in enumerate(poses):
        hips = hips / scale + hips_offset
        # UE and FBX use the same 30 Hz timeline. Hold the last contact if the
        # FBX exporter repeated the final pose.
        sample = min(index, len(contact) // 2 - 1) * 2
        distance, weight = contact[sample:sample + 2]
        channels = {
            "Hips.position": hips,
            "V3SupportGrip.position": Vector((weight, distance * weight, 0)),
        }
        for name, parent in parents.items():
            rotation = rotations[name]
            if parent is None:
                channels[f"{name}.quaternion"] = rotation
            else:
                parent_rotation = rotations[parent]
                channels[f"{name}.quaternion"] = parent_rotation.inverted() @ rotation
        frames.append(channels)
    return frames, roots


def seconds(frames):
    return (len(frames) - 1) / FPS


def measure_gait_cycles(source):
    cycles = {}
    for path in (source / "RM").glob(f"{SOURCE_PREFIX}*_Loopable_RM.FBX"):
        name = path.stem.removeprefix(SOURCE_PREFIX).removesuffix("_RM")
        if not (name.startswith("Walk_") or name == "Run_Fw_Loopable"):
            continue
        roots = source_samples(source, "RM", name)
        # The FBX includes a stationary sample after the stride has closed.
        while len(roots) > 2 and (roots[-1] - roots[-2]).length < 1e-6:
            roots.pop()
        travel = roots[-1] - roots[0]
        travel.y = 0
        distance = travel.length
        if distance < 1e-6:
            raise ValueError(f"Missing root motion for {name}")
        # Follow the source's foot travel on the fixed-speed game path, while
        # keeping some of the original timing of the leg swinging through.
        duration = seconds(roots)
        distance_times = [(p - roots[0]).dot(travel) / distance**2 * duration for p in roots]
        times = [round((index / FPS + t) * 0.5, 7) for index, t in enumerate(distance_times)]
        if any(b <= a for a, b in zip(times, times[1:])):
            raise ValueError(f"Non-increasing gait cycle times for {name}")
        cycles[name] = (times, round(distance / duration, 5))
    return cycles


def as_clip(name, frames, cycle_times=None):
    if cycle_times is None:
        times = [round(index / FPS, 7) for index in range(len(frames))]
    else:
        if len(frames) not in (len(cycle_times), len(cycle_times) + 1):
            raise ValueError(f"Gait poses do not match root motion for {name}")
        # Keep exactly one closing key, including the support-hand track.
        frames = frames[:len(cycle_times) - 1] + [frames[0]]
        times = cycle_times
    tracks = []
    for binding, initial in frames[0].items():
        values = []
        previous = None
        for frame in frames:
            value = frame[binding]
            if isinstance(initial, Quaternion):
                if previous is not None and value.dot(previous) < 0:
                    value = value.copy()
                    value.negate()
                previous = value
                value = (value.x, value.y, value.z, value.w)
            values.extend(round(component, 6) for component in value)
        tracks.append({
            "name": binding,
            "type": "quaternion" if isinstance(initial, Quaternion) else "vector",
            "times": times,
            "values": values,
        })
    return {"name": name, "duration": seconds(frames), "tracks": tracks}


def export_preview_library(source, rig, contacts, destination, gait_cycles):
    entries = []
    for mode in ("IP", "RM"):
        for fbx in sorted((source / mode).glob(f"{SOURCE_PREFIX}*_{mode}.FBX")):
            name = fbx.stem.removeprefix(SOURCE_PREFIX).removesuffix(f"_{mode}")
            relative = Path(mode, f"{name}.json")
            target = destination / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            frames, _ = source_samples(source, mode, name, rig, contacts, preview_in_place=mode == "RM")
            if len(frames) < 2:
                raise ValueError(f"Expected at least two samples in {fbx.name}")
            times = gait_cycles[name][0] if name in gait_cycles else None
            clip = as_clip(f"{mode}/{name}", frames, times)
            if name == "Run_Fw_Loopable":
                # Older eight-action packs load their run from the library.
                clip["gaitSpeed"] = gait_cycles[name][1]
            target.write_text(json.dumps(clip, separators=(",", ":"), allow_nan=False))
            entries.append({"id": clip["name"], "name": name, "mode": mode, "file": relative.as_posix()})
        print(f"Prepared {mode} preview clips ({len(entries)} total)", flush=True)
    manifest = destination / "manifest.json"
    temporary = manifest.with_suffix(".tmp")
    temporary.write_text(json.dumps({"format": "endless-descent-v3-library", "clips": entries}, separators=(",", ":")))
    temporary.replace(manifest)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Mixamo folder containing IP and RM")
    parser.add_argument("knight", type=Path, help="The game's assets/knight.glb")
    parser.add_argument("output", type=Path, help="Local destination for the motion JSON")
    parser.add_argument("--library", type=Path, help="Local destination for individual preview clips and their manifest")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    rig = read_rig(args.knight)
    support = json.loads(Path(__file__).with_name("v3-support-grip.json").read_text())
    if support["fps"] != FPS or support["format"] != "endless-descent-support-grip-v1":
        raise ValueError("Expected V3 support-hand reference samples at 30 fps")
    contacts = support["clips"]

    def in_place(name):
        frames, _ = source_samples(args.source, "IP", name, rig, contacts)
        return frames

    idle = in_place("Idle1")
    walk = in_place("Walk_Fw_Loopable")
    back_walk = in_place("Walk_Bw_Loopable")
    run = in_place("Run_Fw_Loopable")
    attack = in_place("Attack1_Stage1")
    combo = in_place("Attack1_Stage2")
    finisher = in_place("Attack1_Stage3")
    guard_start = in_place("Defense_Start")
    guard_hold = in_place("Defense_Idle")
    guard_offset = guard_start[-1]["Hips.position"] - guard_hold[0]["Hips.position"]
    for frame in guard_hold:
        frame["Hips.position"] += guard_offset
    roll, roots = source_samples(args.source, "RM", "Roll_Bw", rig, contacts, remove_roll_travel=True)
    travel = roots[0].z - roots[-1].z
    roll_curve = [0]
    for root in roots[1:]:
        roll_curve.append(round(max(roll_curve[-1], (roots[0].z - root.z) / travel), 6))
    roll_curve[-1] = 1

    gait_cycles = measure_gait_cycles(args.source)
    forward_times, forward_speed = gait_cycles["Walk_Fw_Loopable"]
    backward_times, backward_speed = gait_cycles["Walk_Bw_Loopable"]
    run_times, run_speed = gait_cycles["Run_Fw_Loopable"]
    gait_times = {"WalkForward": forward_times, "WalkBackward": backward_times, "RunForward": run_times}

    clips = {
        "Idle": idle,
        "WalkForward": walk,
        "WalkBackward": back_walk,
        "RunForward": run,
        "Guard": guard_start[:-1] + guard_hold,
        "Attack": attack + in_place("Attack1_Stage1_Back"),
        "Combo": combo + in_place("Attack1_Stage2_Back"),
        "Finisher": finisher,
        "RollBackward": roll,
    }
    pack = {
        "format": "endless-descent-sword-v3",
        "settings": {
            "comboJoinSeconds": seconds(attack),
            "finisherJoinSeconds": seconds(combo),
            "guardLoopStart": seconds(guard_start),
            "forwardGaitSpeed": forward_speed,
            "backwardGaitSpeed": backward_speed,
            "runGaitSpeed": run_speed,
            "rollCurve": roll_curve,
        },
        "clips": [as_clip(name, frames, gait_times.get(name)) for name, frames in clips.items()],
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(pack, separators=(",", ":"), allow_nan=False))
    print(f"Created local V3 motion pack: {args.output}")
    if args.library:
        export_preview_library(args.source, rig, contacts, args.library, gait_cycles)


if __name__ == "__main__":
    main()
