# Eternal Wars (RIG): the game's deform skeleton (names, parents) and how it maps to the Rigify control rig. Pure data.
#
# The 19 bones of render/actors/rig.js keep their names and roles (root, hips, spine, chest, head, uArm/fArm/hand L R, thigh/shin L R,
# tail0-2, hair), so glb.js clip playback and held.js hand sockets keep working; everything else is new:
#   spine1 neck clavL/R uArm?_twist fArm?_twist footL/R toeL/R thumb0-2 index0-2 fingers0-2 (middle+ring+pinky) weapon_L/R hair1 hair2
# Every game bone copies one bone of the generated Rigify rig (ORG-* follows whatever the controls do, IK or FK), except the twist
# bones, which take a share of the twist of the hand / upper arm (their constraints, see bl_build.py).

SIDES = ("L", "R")

# game bone -> (parent, rigify bone it copies)
def game_bones(cloth_parent="chest", long_hair=True):
    out = [
        ("root", None, "root"),
        # the torso copies Rigify's spine FK controls: they carry the torso / hips / chest controls too, while basic_spine's ORG
        # bones ride on the tweaks one joint below (a twist lag the game must not inherit)
        ("hips", "root", "spine_fk"),
        ("spine", "hips", "spine_fk.001"),
        ("spine1", "spine", "spine_fk.002"),
        ("chest", "spine1", "spine_fk.003"),
        ("neck", "chest", "ORG-spine.004"),
        ("head", "neck", "ORG-spine.006"),
    ]
    for s in SIDES:
        out += [
            (f"clav{s}", "chest", f"ORG-shoulder.{s}"),
            (f"uArm{s}", f"clav{s}", f"ORG-upper_arm.{s}"),
            (f"uArm{s}_twist", f"uArm{s}", None),
            (f"fArm{s}", f"uArm{s}", f"ORG-forearm.{s}"),
            (f"fArm{s}_twist", f"fArm{s}", None),
            (f"hand{s}", f"fArm{s}", f"ORG-hand.{s}"),
        ]
        for g, rg in (("thumb", "thumb"), ("index", "f_index"), ("fingers", "f_middle")):
            for i in range(3):
                out.append((f"{g}{i}{s}", f"hand{s}" if i == 0 else f"{g}{i - 1}{s}", f"ORG-{rg}.0{i + 1}.{s}"))
        out.append((f"weapon_{s}", f"hand{s}", f"ORG-weapon.{s}"))
    for s in SIDES:
        out += [
            (f"thigh{s}", "hips", f"ORG-thigh.{s}"),
            (f"shin{s}", f"thigh{s}", f"ORG-shin.{s}"),
            (f"foot{s}", f"shin{s}", f"ORG-foot.{s}"),
            (f"toe{s}", f"foot{s}", f"ORG-toe.{s}"),
        ]
    out += [
        ("tail0", cloth_parent, "ORG-cloth"),
        ("tail1", "tail0", "ORG-cloth.001"),
        ("tail2", "tail1", "ORG-cloth.002"),
        ("hair", "head", "ORG-hair"),
    ]
    if long_hair:
        out += [("hair1", "hair", "ORG-hair.001"), ("hair2", "hair1", "ORG-hair.002")]
    return out


# the 19 bones of the procedural skeleton (render/actors/rig.js BONES, the order of the baked pose arrays)
PROC = ["root", "hips", "spine", "chest", "head", "uArmL", "fArmL", "handL", "uArmR", "fArmR", "handR",
        "thighL", "shinL", "thighR", "shinR", "tail0", "tail1", "tail2", "hair"]
PROC_PARENT = {"hips": "root", "spine": "hips", "chest": "spine", "head": "chest", "uArmL": "chest", "fArmL": "uArmL", "handL": "fArmL",
               "uArmR": "chest", "fArmR": "uArmR", "handR": "fArmR", "thighL": "hips", "shinL": "thighL", "thighR": "hips", "shinR": "thighR",
               "tail0": "chest", "tail1": "tail0", "tail2": "tail1", "hair": "head"}

# Rigify controls that take the retargeted animation, and the game bone each one follows. FK and IK are both baked; the clips play in FK
# (IK_FK = 1 keyed), so an animator can switch any limb to IK (Rigify's snap buttons) and keep the pose.
def control_map(rig_bones, long_hair=True):
    m = {"root": "root", "hips": "hips"}
    for i, g in enumerate(("hips", "spine", "spine1", "chest")):
        n = "spine_fk" if i == 0 else f"spine_fk.00{i}"
        if n in rig_bones:
            m[n] = g
    m.update({"neck": "neck", "head": "head"})
    for s in SIDES:
        m.update({
            f"shoulder.{s}": f"clav{s}",
            f"upper_arm_fk.{s}": f"uArm{s}", f"forearm_fk.{s}": f"fArm{s}", f"hand_fk.{s}": f"hand{s}",
            f"hand_ik.{s}": f"hand{s}", f"upper_arm_ik_target.{s}": f"uArm{s}",
            f"thigh_fk.{s}": f"thigh{s}", f"shin_fk.{s}": f"shin{s}", f"foot_fk.{s}": f"foot{s}", f"toe_fk.{s}": f"toe{s}",
            f"foot_ik.{s}": f"foot{s}", f"thigh_ik_target.{s}": f"thigh{s}", f"toe_ik.{s}": f"toe{s}",
        })
        for g, rg in (("thumb", "thumb"), ("index", "f_index"), ("fingers", "f_middle")):
            for i in range(3):
                m[f"{rg}.0{i + 1}.{s}"] = f"{g}{i}{s}"
    for i, n in enumerate(("cloth", "cloth.001", "cloth.002")):
        m[n] = f"tail{i}"
    m["hair"] = "hair"
    if long_hair:
        m.update({"hair.001": "hair1", "hair.002": "hair2"})
    return {c: g for c, g in m.items() if c in rig_bones}


# clip names the game knows (render/actors/clips.js); enemies add windup attack recover block
CLIPS = ["idle", "run", "dash", "strike1", "strike2", "strike3", "special", "cast", "hurt", "death", "rise", "talk",
         "windup", "attack", "recover", "block"]
