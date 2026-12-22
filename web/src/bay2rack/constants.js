// What bay2rack.scad offers, by its own names: the fills, the modules, the ports, the screws, the filaments.

export const FILLS = ['keystone', 'buttons', 'fan40', 'fan60', 'fan80', 'fan92', 'fan120', 'vent', 'cable', 'label', 'blank'];
export const MODULES = ['ms105g', 'uswflex', 'ux', 'kvm', 'nkvm', 'pi', 'piblade', 'dev1', 'dev2', 'hdd', 'ssd', 'patch', 'fan40', 'fan60', 'fan80', 'fan92', 'fan120', 'buttons',
  'vent', 'blank', 'cable', 'label'];
// trays that hold a list of boxes, written "kvm:jet+nano": choices, how many, default
export const TRAYS = {
  kvm: { items: ['jet', 'nano', 'custom'], max: 3, def: 'jet+nano' },
  pi: { items: ['pi5', 'pi4', 'pi3', 'zero'], max: 2, def: 'pi5' },
  piblade: { items: ['pi5', 'pi4', 'pi3'], max: 4, def: 'pi5+pi5+pi5' },
  nkvm: { items: ['side', 'ks'], max: 1, def: 'side' },                 // NanoKVM bay: standing outside, or behind a keystone
};
export const KVM_DIMS = { jet: 'jetkvm_dims', nano: 'nanokvm_dims', custom: 'kvm_custom' };
// device modules -> the parameters holding their size (W, H, D)
export const DEVICE_DIMS = {
  ms105g: ['ms_w', 'ms_h', 'ms_d'], uswflex: ['usw_dims'], ux: ['ux_dims'],
  dev1: ['dev1_dims'], dev2: ['dev2_dims'], hdd: ['hdd_dims'], ssd: ['ssd_dims'], piblade: ['pi_blade_pitch'], nkvm: ['nkvm_dims', 'nkvm_headroom'],
};
export const PORTS = ['rj45m', 'rj45', 'hdmi', 'usb', 'rca', 'jack', 'toslink', 'cover', 'pass', 'none'];
export const SCREWS = ['M3', 'M4', 'M5', 'M6', '10-32', '12-24'];
export const FIXINGS = ['heatset', 'tap', 'nut_trap', 'square_nut', 'channel'];
export const BAY_FIXINGS = ['heatset', 'tap', 'nut', 'clearance'];
export const TESTS = ['test_bay', 'test_rack', 'test_keystone'];
// filament colours: [adapter, fillers, modules] - slightly different so the parts read apart
export const FILAMENTS = {
  beige: [0xafa995, 0xb4ae9a, 0xb9b39f], black: [0x26282c, 0x2e3035, 0x36383d], gray: [0x8a9098, 0x979da5, 0xa4aab2], white: [0xe6e6e1, 0xdcdcd6, 0xefefea],
  blue: [0x2d58a6, 0x3564b5, 0x3f70c2], red: [0xa83029, 0xb63c35, 0xc24841], green: [0x2d7a4c, 0x378858, 0x429564],
};
// heat-set insert holes of the hardware table (standards.scad), shown when the parameter is 0
export const INSERT_D = { M3: 4.2, M4: 5.6, M5: 6.4, M6: 8, '6-32': 4.4, '10-32': 6.4, '12-24': 7.1 };
// the fits to tune after printing the test pieces
export const FITS = ['sleeve_clearance', 'height_clearance', 'bezel_clearance', 'ks_fit', 'cover_clear', 'mount_clear', 'rack_insert_d',
  'bay_insert_d', 'nkvm_insert_d', 'mx_cut'];
