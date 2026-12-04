// bay2rack - Perforated cover for a 3.5in floppy bay
// Part of bay2rack.scad (included after the parameters). License: CC BY-NC-SA 4.0
//
// The narrow bay of a 90s case, where the floppy drive went, closed by a printed face with the vents of the
// vent fill (vent_style, vent_margin). It is fixed like the adapter: two side rails that go into the bay, with
// the bay screws (bay_screw, bay_fixing: heat-set inserts by default) through the case's side holes.
//
// 3.5in bay, from SFF-8301 (the 3.5in drive form factor) - measure your own case, the parameters are there:
//   drive width 101.6 mm (4.00in), height 25.4 mm (1.00in, a floppy drive or a 1in hard disk)
//   side holes 28.5 mm behind the front of the drive's chassis (the next pair 101.6 mm further back,
//   out of reach of a cover), 6.35 mm above the bottom; M3 screws
//   the face of a floppy drive sits a few mm in front of its chassis, as deep as the case front (fdc_depth)
//
// Coordinates as the assembly (lib/config.scad): x across, y = 0 the case front plane (front of the drive's
// chassis), +y into the case, z = 0 the bottom of the floppy bay. Prints face down, the rails standing up,
// without supports (the 45 deg gussets and teardrop bosses, like the adapter's).

fdc_face_w = fdc_w - bezel_clearance;                // through the case's opening, like the 5.25in bezel
fdc_face_h = fdc_h - bezel_clearance;
fdc_sw     = (fdc_w - sleeve_clearance) / 2;         // rails: outer half width in the bay
fdc_skin   = 2.4;                                    // the perforated face
fdc_rim    = 2.0;                                    // its skirt round the edge, back to the case front plane
fdc_rail_d = fdc_hole_y + boss_d / 2 + 5;            // how far the rails go into the bay
fdc_rail_z = [0.3, fdc_face_h - 0.3];                // rails: the bay's height, less a little to slide in
fdc_hz     = fdc_hole_z;

module floppy_cover() {
    t = fdc_depth;
    z0 = bezel_clearance / 2;                        // the face, centred in the opening
    difference() {
        union() {
            // the face: a chamfered plate like the 5.25in bezels, hollow behind (a skirt round its edge)
            difference() {
                translate([0, 0, z0]) plate(fdc_face_w, fdc_face_h, t, frame_chamfer);
                translate([-fdc_face_w / 2 + fdc_rim, -t + fdc_skin, z0 + fdc_rim])
                    cube([fdc_face_w - 2 * fdc_rim, t - fdc_skin + eps, fdc_face_h - 2 * fdc_rim]);
            }
            // the rails into the bay, with a 45 deg gusset into the face
            for (s = [-1, 1]) mirror([s > 0 ? 0 : 1, 0, 0]) {
                translate([fdc_sw - wall_t, -t + fdc_skin - eps, fdc_rail_z[0]])
                    cube([wall_t, fdc_rail_d + t - fdc_skin + eps, fdc_rail_z[1] - fdc_rail_z[0]]);
                translate([0, 0, fdc_rail_z[0]]) linear_extrude(fdc_rail_z[1] - fdc_rail_z[0])
                    polygon([[fdc_sw - wall_t - 5, -t + fdc_skin - eps], [fdc_sw - wall_t + eps, -t + fdc_skin - eps],
                             [fdc_sw - wall_t + eps, -t + fdc_skin + 5]]);
            }
            // a boss behind each side hole, for the insert (or the pilot hole, or the nut)
            if (bay_fixing != "none" && boss_l > 0) for (s = [-1, 1])
                translate([s * (fdc_sw - wall_t) + s * eps, fdc_hole_y, fdc_hz]) rotate([0, s > 0 ? -90 : 90, 0])
                    hull() {
                        for (dy = [-1, 1]) translate([0, dy * b_slot / 2, 0]) cylinder(d = boss_d, h = boss_l);
                        translate([0, -b_slot / 2 - boss_d * 0.75, 0]) cylinder(d = 0.2, h = boss_l);
                    }
        }
        // the vents, through the face skin only (the style of the vent fill)
        translate([0, -t + fdc_skin, z0]) vent_cut(fdc_face_w, fdc_face_h, fdc_skin);
        // the screw holes, as the adapter's
        if (bay_fixing != "none") for (s = [-1, 1])
            translate([s * (fdc_sw + eps), fdc_hole_y, fdc_hz]) rotate([0, s > 0 ? -90 : 90, 0]) {
                L = b_len + 2 * eps;
                if (bay_fixing == "heatset")
                    cylinder(d = B[2], h = min(B[3] + 0.6, L));
                else {
                    d = bay_fixing == "tap" ? B[1] : B[0];
                    hull() for (dy = [-1, 1]) translate([0, dy * b_slot / 2, 0]) cylinder(d = d, h = L);
                    if (bay_fixing == "nut")
                        hull() for (dy = [-1, 1]) translate([0, dy * b_slot / 2, L - B[5] - 0.4])
                            rotate([0, 0, 30]) cylinder(d = (B[4] + 0.3) / cos(30), h = B[5] + 0.4 + eps, $fn = 6);
                }
            }
    }
}

// the bill of materials: the covers of the kit (the assembly) or the one being printed
n_fdc = part == "assembly" ? floppy_covers : part == "floppy_cover" ? 1 : 0;
if (n_fdc > 0 && bay_fixing != "none")
    bom("floppy bay cover", 2 * n_fdc, bay_screw, bay_L, bay_screw_head, bay_fixing, B);
if (part == "floppy_cover" && fdc_hole_y + boss_d / 2 + 1 > fdc_rail_d)
    echo("WARNING: the floppy cover's side hole is past the end of its rails");
