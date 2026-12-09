"""Compare source and playable skin with Blender's BVH. No scene changes.
blender -b -P scripts/play-mesh/check-surface.py -- assets/knight-v3.glb assets/play/v3.glb
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def read_skin(path):
    data = Path(path).read_bytes()
    size = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:20+size])
    prim = doc["meshes"][0]["primitives"][0]

    def read(i):
        a = doc["accessors"][i]
        offset = size+28+doc["bufferViews"][a["bufferView"]].get("byteOffset", 0)+a.get("byteOffset", 0)
        width = {"VEC2":2,"VEC3":3,"VEC4":4,"SCALAR":1,"MAT4":16}[a["type"]]
        dtype = {5121:"u1",5123:"<u2",5125:"<u4",5126:"<f4"}[a["componentType"]]
        return np.frombuffer(data, dtype, a["count"]*width, offset).reshape((-1,width))

    attrs = {s:read(i) for s,i in prim["attributes"].items()}
    joint_count = len(doc["skins"][0]["joints"])
    weights = np.zeros((len(attrs["POSITION"]), joint_count))
    np.add.at(weights, (np.arange(len(weights))[:,None],attrs["JOINTS_0"]), attrs["WEIGHTS_0"])
    return dict(doc=doc, pos=attrs["POSITION"].astype("float64"), uv=attrs["TEXCOORD_0"], weights=weights,
                triangles=read(prim["indices"]).ravel().reshape((-1,3)), attrs=attrs,
                ibm=read(doc["skins"][0]["inverseBindMatrices"]))


def ratio(p, triangle):
    a,b,c = triangle
    u,v,w = b-a,c-a,p-a
    uu,uv,vv,wu,wv = u@u,u@v,v@v,w@u,w@v
    det = uu*vv-uv*uv
    if det < 1e-24:
        return np.eye(3)[np.linalg.norm(triangle-p,axis=1).argmin()]
    beta,gamma = (vv*wu-uv*wv)/det,(uu*wv-uv*wu)/det
    return np.array([1-beta-gamma,beta,gamma])


def chart_ids(source):
    # Do not project onto a different overlapping armor plate or atlas island.
    # Weld coincident UV+position corners, then find connected source charts.
    points = source["attrs"]["POSITION"]
    uvs = source["attrs"]["TEXCOORD_0"]
    rows = [points[i].tobytes()+uvs[i].tobytes() for i in range(len(points))]
    unique = {key:i for i,key in enumerate(rows)}
    parents = [unique[row] for row in rows]
    def root(point):
        while parents[point] != point:
            parents[point] = parents[parents[point]]
            point = parents[point]
        return point
    for a,b,c in source["triangles"]:
        joint = root(a)
        parents[root(b)] = joint
        parents[root(c)] = joint
    return np.array([root(i) for i in range(len(rows))])


def measure(source, result, original_ids, result_ids, charts):
    positions, triangles = result["pos"],result["triangles"]
    target_charts = charts[result_ids[triangles]]
    assert np.all(target_charts == target_charts[:,0,None]), "Collapsed edge across source charts"
    chart_trees = {}
    for chart in np.unique(target_charts[:,0]):
        faces = triangles[target_charts[:,0] == chart]
        points, local_ids = np.unique(faces, return_inverse=True)
        tree = BVHTree.FromPolygons(positions[points].tolist(), local_ids.reshape((-1,3)).tolist(), all_triangles=True)
        chart_trees[chart] = (tree, faces)
    # Shared triangles with identical corner attributes have exactly zero error.
    preserved = {tuple(sorted(result_ids[t])) for t in triangles}
    changed = [t for t in source["triangles"] if tuple(sorted(original_ids[t])) not in preserved]
    errors = []
    for face in changed:
        p = source["pos"][face].mean(axis=0)
        corners = Vector(p)
        tree, chart_faces = chart_trees[charts[original_ids[face[0]]]]
        hit, _, index, dist = tree.find_nearest(corners)
        target = chart_faces[index]
        b = ratio(np.array(hit), positions[target])
        uv = np.linalg.norm(source["uv"][face].mean(axis=0)-b@result["uv"][target])
        weights = np.abs(source["weights"][face].mean(axis=0)-b@result["weights"][target]).sum()/2
        errors.append((dist*1000, uv, weights))
    measurements = np.array(errors).reshape((-1,3))
    def stats(values):
        if not len(values):
            return dict(p50=0.0,p95=0.0,p99=0.0,maximum=0.0)
        return dict(p50=float(np.percentile(values,50)), p95=float(np.percentile(values,95)),
                    p99=float(np.percentile(values,99)), maximum=float(values.max()))
    return {"allTriangleCenters":len(source["triangles"]),"changedTriangleCenters":len(changed),
            "changedCenterRestDistanceMm":stats(measurements[:,0]),"changedCenterUVL2":stats(measurements[:,1]),
            "changedCenterSkinWeightTotalVariation":stats(measurements[:,2])}


def main(paths):
    source,reduced = map(read_skin, paths)
    assert source["doc"]["nodes"] == reduced["doc"]["nodes"]
    assert source["doc"]["skins"] == reduced["doc"]["skins"]
    assert source["ibm"].tobytes() == reduced["ibm"].tobytes()
    def vertices(skin):
        return [b"".join(stream[i].tobytes() for stream in skin["attrs"].values()) for i in range(len(skin["pos"]))]
    source_vertices = vertices(source)
    lookup = {value:i for i,value in enumerate(source_vertices)}
    original = np.array([lookup[v] for v in source_vertices])
    kept = np.array([lookup[v] for v in vertices(reduced)])
    charts = chart_ids(source)
    result = dict(matchedSourceCharts=len(set(charts)),originalVertices=len(original), retainedVertices=len(kept), exactRetainedAttributes=True,
                  sourceToPlay=measure(source,reduced,original,kept,charts),playToSource=measure(reduced,source,kept,original,charts))
    print(json.dumps(result,indent=2))


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--")+1:])
