"""Blender (5.3, background) step of the animation libraries: Rocketbox clip FBXs -> one raw GLB of baked clips on the reference rig.

  blender -b --factory-startup --python scripts/people/blender_anims.py -- --rig X.fbx --clips clips.json --out raw.glb --meta meta.json

clips.json: [{"name": "walk", "take": "m_walk_neutral_01", "path": ".../m_walk_neutral_01.max.fbx"}, ...]

Method (per clip, per frame):
- the clip FBX imports as an armature object (the Biped `Bip01` node, animated: it carries the body's travel and heading) with
  121 bones (`*Nub` leaf bones included), plus a `MotionExtractionHelper` that records the extracted ground motion;
- the world matrix of every body bone (52: no face bones, no Nubs) is read from the evaluated clip armature; the helper's
  ground translation (x, y) is subtracted from the pelvis, so every clip plays IN PLACE (the helper's travel / time is the
  clip's ground speed); rotations are copied in world space (both rigs come from the same Biped, same bone axis convention),
  so the result does not depend on the clip file's own rest pose;
- the reference rig (a normalised avatar armature: identity object, metres, facing -Y) gets one quaternion key per body bone
  per frame + the pelvis location; the armature root `Bip01` stays at rest (its motion is folded into `Bip01 Pelvis`);
- every baked action becomes a muted NLA track named by the logical clip name, exported with NLA_TRACKS (one glTF animation per
  track, fully sampled). post_anims.py does the rest (channel filter, loops, fps, key reduction, quantisation).
"""
import bpy, sys, os, json, math, argparse
import numpy as np
from mathutils import Matrix, Vector, Quaternion

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument('--rig', required=True)
ap.add_argument('--clips', required=True)
ap.add_argument('--out', required=True)
ap.add_argument('--meta', required=True)
a = ap.parse_args(argv)

FPS = 30
FACE = ('Eye', 'Jaw', 'Lip', 'lip', 'Tongue', 'Mouth', 'Masseter', 'Caninus', 'Cheek', 'brow', 'Nose')


def log(*x):
    print('[anims]', *x, flush=True)


def is_body(name):
    return name.startswith('Bip01 ') and 'Nub' not in name and not any(k in name for k in FACE)


bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.fps = FPS
sc.render.fps_base = 1.0

# ---- reference rig ---------------------------------------------------------------------------------------------------
bpy.ops.import_scene.fbx(filepath=a.rig, use_anim=False)
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
for o in list(bpy.data.objects):
    if o is not rig:
        bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
rig.name = 'Bip01'
rig.data.name = 'Bip01'
for pb in rig.pose.bones:
    pb.rotation_mode = 'QUATERNION'
bones = rig.data.bones
order = []  # parents before children


def walk(b):
    order.append(b.name)
    for c in b.children:
        walk(c)


for b in bones:
    if not b.parent:
        walk(b)
body = [n for n in order if is_body(n)]
assert len(bones) == 80 and len(body) == 52, (len(bones), len(body))
rest = {n: bones[n].matrix_local.copy() for n in order}
rest_rel = {}
for n in body:
    p = bones[n].parent
    rest_rel[n] = (rest[p.name].inverted() @ rest[n]).to_3x3() if p else None
log('rig', os.path.basename(a.rig), 'body bones', len(body), 'pelvis rest z', round(rest['Bip01 Pelvis'].translation.z, 4))

clips = json.load(open(a.clips))
meta = {'rig': os.path.basename(a.rig), 'fps': FPS, 'bodyBones': body, 'clips': []}
actions = []

for c in clips:
    before = set(bpy.data.objects)
    before_act = set(bpy.data.actions)
    bpy.ops.import_scene.fbx(filepath=c['path'], use_anim=True)
    new = [o for o in bpy.data.objects if o not in before]
    A = next(o for o in new if o.type == 'ARMATURE')
    H = next((o for o in new if o.name.startswith('MotionExtractionHelper')), None)
    f0, f1 = (int(round(v)) for v in A.animation_data.action.frame_range)
    n = f1 - f0 + 1
    # rest-axis sanity: the clip armature's bone frames vs the rig's (same Biped convention -> small angles)
    Aw = A.matrix_world.copy()
    rest_diff = 0.0
    for bn in ('Bip01 L UpperArm', 'Bip01 Spine1', 'Bip01 R Thigh'):
        q1 = (A.matrix_world @ A.data.bones[bn].matrix_local).decompose()[1]
        q2 = rest[bn].to_quaternion()
        rest_diff = max(rest_diff, math.degrees(q1.rotation_difference(q2).angle))
    quats = np.zeros((n, len(body), 4))
    pel = np.zeros((n, 3))
    pel_loc = np.zeros((n, 3))
    helper = np.zeros((n, 3))
    hyaw = np.zeros(n)
    hips = np.zeros((n, 2, 3))
    for i, f in enumerate(range(f0, f1 + 1)):
        sc.frame_set(f)
        mw = A.matrix_world
        hp = H.matrix_world.translation if H else Vector((0, 0, 0))
        helper[i] = hp[:]
        hyaw[i] = H.matrix_world.to_euler().z if H else 0.0
        world = {}
        for j, bn in enumerate(body):
            loc, rot, _s = (mw @ A.pose.bones[bn].matrix).decompose()
            world[bn] = rot
            if bn == 'Bip01 Pelvis':
                pel[i] = (loc.x - hp.x, loc.y - hp.y, loc.z)
        hips[i, 0] = (mw @ A.pose.bones['Bip01 L Thigh'].head)[:]
        hips[i, 1] = (mw @ A.pose.bones['Bip01 R Thigh'].head)[:]
        for j, bn in enumerate(body):
            p = bones[bn].parent
            if p is None:   # Bip01 Pelvis: pose basis relative to its rest matrix (location in the bone's rest frame)
                M = Matrix.Translation(Vector(pel[i])) @ world[bn].to_matrix().to_4x4()
                basis = rest[bn].inverted() @ M
                q = basis.to_quaternion()
                pel_loc[i] = basis.translation[:]
            else:           # basis = rest_rel^-1 * parent_world^-1 * world (rotation only)
                R = rest_rel[bn].transposed() @ world[p.name].to_matrix().transposed() @ world[bn].to_matrix()
                q = R.to_quaternion()
            quats[i, j] = (q.w, q.x, q.y, q.z)
    # quaternion sign continuity
    for i in range(1, n):
        flip = np.sum(quats[i] * quats[i - 1], axis=1) < 0
        quats[i][flip] *= -1
    # ---- action with one key per frame ----
    act = bpy.data.actions.new(c['name'])
    act.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = act
    frames = np.arange(f0, f1 + 1, dtype=np.float64)

    def put(path, idx, vals, group):
        fc = act.fcurve_ensure_for_datablock(rig, path, index=idx, group_name=group)
        fc.keyframe_points.add(len(vals))
        co = np.empty(len(vals) * 2); co[0::2] = frames; co[1::2] = vals
        fc.keyframe_points.foreach_set('co', co.tolist())
        fc.keyframe_points.foreach_set('interpolation', [1] * len(vals))  # LINEAR
        fc.update()

    for j, bn in enumerate(body):
        for k in range(4):
            put(f'pose.bones["{bn}"].rotation_quaternion', k, quats[:, j, k], bn)
    for k in range(3):
        put('pose.bones["Bip01 Pelvis"].location', k, pel_loc[:, k], 'Bip01 Pelvis')
    rig.animation_data.action = None
    actions.append((c['name'], act, f0, f1))
    # ---- measurements ----
    dur = (f1 - f0) / FPS
    disp = helper[-1] - helper[0]
    dist = float(np.hypot(disp[0], disp[1]))
    hipv = hips[:, 0, :2] - hips[:, 1, :2]          # right -> left hip, ground plane
    yaw = np.unwrap(np.arctan2(hipv[:, 1], hipv[:, 0]))
    m = {'name': c['name'], 'take': c['take'], 'f0': f0, 'f1': f1, 'frames': n, 'dur': round(dur, 4),
         'helper': [round(v, 4) for v in disp], 'helperYaw': round(math.degrees(hyaw[-1] - hyaw[0]), 2),
         'speed': round(dist / dur, 4) if dur > 0 else 0.0, 'turn': round(math.degrees(yaw[-1] - yaw[0]), 1),
         'pelvis0': [round(v, 4) for v in pel[0]], 'pelvis1': [round(v, 4) for v in pel[-1]],
         'pelvisZ': [round(float(pel[:, 2].min()), 4), round(float(pel[:, 2].max()), 4)], 'restAxisDiffDeg': round(rest_diff, 2)}
    meta['clips'].append(m)
    log(c['name'], c['take'], 'frames', n, 'dur', m['dur'], 'speed', m['speed'], 'turn', m['turn'], 'helperYaw', m['helperYaw'],
        'pelvisZ', m['pelvisZ'], 'restAxisDiff', m['restAxisDiffDeg'])
    # ---- clean up the imported clip ----
    for o in new:
        data = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        if data is not None and data.users == 0:
            if isinstance(data, bpy.types.Armature): bpy.data.armatures.remove(data)
    for ac in list(bpy.data.actions):
        if ac not in before_act and ac is not act:
            bpy.data.actions.remove(ac)

# ---- NLA tracks + export --------------------------------------------------------------------------------------------
ad = rig.animation_data
ad.action = None
for name, act, f0, f1 in actions:
    tr = ad.nla_tracks.new()
    tr.name = name
    st = tr.strips.new(name, f0, act)
    if act.slots:
        st.action_slot = act.slots[0]
    tr.mute = True
for pb in rig.pose.bones:
    pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0); pb.scale = (1, 1, 1)
sc.frame_start = 1
bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(
    filepath=a.out, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
    export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_frame_step=1,
    export_optimize_animation_size=False, export_optimize_animation_keep_anim_armature=True, export_reset_pose_bones=True,
    export_anim_slide_to_zero=True, export_skins=False, export_morph=False, export_def_bones=False, export_materials='NONE',
    export_image_format='NONE', export_extras=False, export_rest_position_armature=True)
json.dump(meta, open(a.meta, 'w'), indent=1)
log('raw ->', a.out, os.path.getsize(a.out))
