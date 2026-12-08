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
    offsets = {}

    def read_bone(index, parent, parent_rotation):
        node = nodes[index]
        name = node["name"]
        parents[name] = parent
        offsets[name] = Vector(node["translation"])
        rotation = parent_rotation @ quaternion(node.get("rotation", (0, 0, 0, 1)))
        rest_rotations[name] = rotation
        for child in node.get("children", []):
            if child in joints:
                read_bone(child, name, rotation)

    hips = next(index for index in joints if nodes[index]["name"] == "Hips")
    read_bone(hips, None, Quaternion())
    scale = by_name["root"]["scale"][0]
    grip = Vector(by_name["FP_Katana"]["translation"])
    sword = document["meshes"][by_name["FP_Katana"]["mesh"]]
    blade = document["accessors"][sword["primitives"][-1]["attributes"]["POSITION"]]
    blade_axis = Vector(blade["max"]).normalized()
    return rest_rotations, parents, offsets, scale, grip, blade_axis


def source_samples(source, mode, name, rig=None, remove_roll_travel=False):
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
        rest_rotations, parents, offsets, scale, grip, blade_axis = rig
        source_basis = GLTF_AXES @ armature.matrix_world.to_quaternion()
        correction = {
            name: (source_basis @ bones[name].bone.matrix_local.to_quaternion()).inverted()
            @ target_rest
            for name, target_rest in rest_rotations.items()
        }
        source_rest_hips = GLTF_AXES @ (
            armature.matrix_world.to_3x3() @ bones["Hips"].bone.head_local
        )
        hips_offset = offsets["Hips"] - source_rest_hips / scale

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
        hips = GLTF_AXES @ (world @ bones["Hips"].head)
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
    for hips, rotations in poses:
        hips = hips / scale + hips_offset
        channels = {"Hips.position": hips}
        positions = {}
        for name, rest_offset in offsets.items():
            parent = parents[name]
            rotation = rotations[name]
            if parent is None:
                positions[name] = hips
                channels[f"{name}.quaternion"] = rotation
            else:
                parent_rotation = rotations[parent]
                positions[name] = positions[parent] + parent_rotation @ rest_offset
                channels[f"{name}.quaternion"] = parent_rotation.inverted() @ rotation

        right_rotation = rotations["RightHand"]
        right_grip = positions["RightHand"] + right_rotation @ grip
        left_grip = positions["LeftHand"] + rotations["LeftHand"] @ Vector((0, grip.y, grip.z))
        handle = right_rotation.inverted() @ (right_grip - left_grip)
        if handle.length < 1e-4:
            weapon_rotation = Quaternion()
        else:
            weight = max(0, min(1, (30 - handle.length) / 10))
            weapon_rotation = Quaternion().slerp(blade_axis.rotation_difference(handle), weight)
        channels["FP_Katana.quaternion"] = weapon_rotation
        frames.append(channels)
    return frames, roots


def seconds(frames):
    return (len(frames) - 1) / FPS


def as_clip(name, frames):
    times = [round(index / FPS, 7) for index in range(len(frames))]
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Mixamo folder containing IP and RM")
    parser.add_argument("knight", type=Path, help="The game's assets/knight.glb")
    parser.add_argument("output", type=Path, help="Local destination for the motion JSON")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    rig = read_rig(args.knight)

    def in_place(name):
        frames, _ = source_samples(args.source, "IP", name, rig)
        return frames

    idle = in_place("Idle1")
    walk = in_place("Walk_Fw_Loopable")
    back_walk = in_place("Walk_Bw_Loopable")
    attack = in_place("Attack1_Stage1")
    combo = in_place("Attack1_Stage2")
    finisher = in_place("Attack1_Stage3")
    guard_start = in_place("Defense_Start")
    guard_hold = in_place("Defense_Idle")
    guard_offset = guard_start[-1]["Hips.position"] - guard_hold[0]["Hips.position"]
    for frame in guard_hold:
        frame["Hips.position"] += guard_offset
    roll, roots = source_samples(args.source, "RM", "Roll_Bw", rig, remove_roll_travel=True)
    travel = roots[0].z - roots[-1].z
    roll_curve = [0]
    for root in roots[1:]:
        roll_curve.append(round(max(roll_curve[-1], (roots[0].z - root.z) / travel), 6))
    roll_curve[-1] = 1

    def gait_speed(name):
        roots = source_samples(args.source, "RM", name)
        return round(abs(roots[-1].z - roots[0].z) / seconds(roots), 5)

    clips = {
        "Idle": idle,
        "WalkForward": walk,
        "WalkBackward": back_walk,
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
            "forwardGaitSpeed": gait_speed("Walk_Fw_Loopable"),
            "backwardGaitSpeed": gait_speed("Walk_Bw_Loopable"),
            "rollCurve": roll_curve,
        },
        "clips": [as_clip(name, frames) for name, frames in clips.items()],
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(pack, separators=(",", ":"), allow_nan=False))
    print(f"Created local V3 motion pack: {args.output}")


if __name__ == "__main__":
    main()
