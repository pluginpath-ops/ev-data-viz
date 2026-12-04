/**
 * Vehicle specification schema — single source of truth for all spec categories,
 * field keys, display labels, input types, and enum options.
 *
 * Both VehicleSpecsDisplay (read-only) and EditSpecsForm (edit modal) derive their
 * structure entirely from this file. Adding a new category or field requires only
 * editing this array — no component changes needed.
 *
 * Field types:
 *   'number'  — numeric input (decimal allowed)
 *   'integer' — numeric input (step=1, integers only)
 *   'boolean' — Yes / No / blank select
 *   'enum'    — select from a fixed list of options
 *   'text'    — free-text input
 *
 * Units — a 'number' or 'integer' field says what it is measured in, one way:
 *   `unit: 'kWh'`      a fixed unit (cased as written; see CANONICAL_UNITS in
 *                      tableColumns.js)
 *   `unitGroup: '…'`   a unit that converts between imperial and metric
 *   `unitless: true`   a count — "no unit" is the field's decision on record
 * Wheel size and screen size are `unit: 'in'`, not the dimension group: both are
 * inches everywhere, metric readers included (a "508 mm" wheel is nobody's size).
 * The label's parenthetical ("Battery Usable (kWh)") is for the editor and
 * View Specs; the vehicle table drops it when it only restates the declared
 * unit, and never reads a unit out of it (tableUnits.test.js).
 *
 * `tableLabel` — optional. A shorter name for the vehicle table's column
 * header, which gets two lines of about 72px (headerFit.test.js checks it).
 * The full name stays in the header's tooltip.
 *
 * `hint` — optional. What the field means where the label cannot say it: the
 * vehicle table's column tooltip, and the label's tooltip in View Specs and
 * the spec editor.
 */

import { CHEMISTRIES, DC_400V_CHARGING } from './platforms';

/**
 * `better: 'lower' | 'higher'` — which way is an improvement, on the rows where
 * that is a fact rather than an opinion.
 *
 * It exists for Compare Specs' "mark best in row", and its absence is the
 * point: most rows have no better direction. More motors, more speakers, a
 * bigger battery — none of those is better without a use case, and washing the
 * winning cell would assert an editorial position the data does not support.
 * So the annotation is opt-in per field, and a row without one stays neutral
 * even with the toggle on.
 *
 * Ground clearance is deliberately NOT annotated, though the design named it.
 * It is a trade-off — clearance against aerodynamics and roll center — and it
 * fails the same test the design applies to everything else.
 */
export const SPEC_CATEGORIES = [
    {
        key: 'pricing',
        label: 'Pricing',
        fields: [
            { key: 'base_price_usd', label: 'Advertised Base Price (USD)', type: 'number', unit: '$', tableLabel: 'Base price' },
        ],
    },
    {
        key: 'powertrain',
        label: 'Powertrain',
        fields: [
            { key: 'drive_type',          label: 'Drive Type',              type: 'enum',
              options: ['FWD', 'RWD', 'AWD'] },
            { key: 'motors',              label: 'Number of Motors',        type: 'integer', unitless: true, tableLabel: 'Motors' },
            { key: 'motor_type',          label: 'Motor Type',              type: 'enum',
              options: ['Permanent Magnet', 'Induction', 'Wound Rotor', 'Switched Reluctance'] },
            { key: 'transmission_speeds', label: 'Transmission Speeds',     type: 'integer', unitless: true, tableLabel: 'Gears' },
            { key: 'horsepower_hp',       label: 'Horsepower (hp)',         type: 'number', better: 'higher', unitGroup: 'power' },
            { key: 'torque_lbft',         label: 'Torque (lb-ft)',          type: 'number', better: 'higher', unitGroup: 'torque' },
            { key: 'battery_gross_kwh',   label: 'Battery Gross (kWh)',     type: 'number', unit: 'kWh' },
        ],
    },
    {
        // NOTHING in this category is measured by EVBench — every value is cited
        // from elsewhere, so the labels say where it came from. Acceleration and
        // top-speed figures are manufacturer claims; the handling/braking figures
        // come from published road tests. Independently-tested acceleration and
        // braking results live separately, in performance_summaries /
        // performance_sessions (see migration 039), and are surfaced with their
        // own provenance so the two are never confused.
        key: 'performance',
        label: 'Performance (Published)',
        fields: [
            { key: 'zero_to_60_mph_sec', label: '0–60 mph (sec) — claimed',     type: 'number', unit: 's', better: 'lower', tableLabel: '0–60 claimed' },
            { key: 'quarter_mile_sec',   label: '¼ Mile (sec) — claimed',       type: 'number', unit: 's', better: 'lower' },
            { key: 'quarter_mile_mph',   label: '¼ Mile Trap Speed — claimed',  type: 'number', better: 'higher', unitGroup: 'speed', tableLabel: '¼ mile trap claimed' },
            { key: 'top_speed_mph',      label: 'Top Speed — claimed',          type: 'number', better: 'higher', unitGroup: 'speed', tableLabel: 'Top speed claimed' },
            { key: 'weight_lbs',         label: 'Curb Weight',                  type: 'number', unitGroup: 'weight' },
            { key: 'braking_60_0_ft',    label: 'Braking 60–0 — published',     type: 'number', better: 'lower', unitGroup: 'feet', tableLabel: 'Braking 60–0' },
            { key: 'braking_70_0_ft',    label: 'Braking 70–0 — published',     type: 'number', better: 'lower', unitGroup: 'feet', tableLabel: 'Braking 70–0' },
            { key: 'lateral_g',          label: 'Lateral Grip (g) — published', type: 'number', unit: 'g', better: 'higher', tableLabel: 'Lateral grip' },
            { key: 'figure_8_sec',       label: 'Figure 8 (sec) — published',   type: 'number', unit: 's', better: 'lower' },
            { key: 'slalom_mph',         label: 'Slalom Speed — published',     type: 'number', better: 'higher', unitGroup: 'speed', tableLabel: 'Slalom speed' },
            { key: 'elk_test_mph',       label: 'Elk Test Speed (Moose Test) — published', type: 'number', better: 'higher', unitGroup: 'speed', tableLabel: 'Elk test speed' },
        ],
    },
    {
        key: 'compute',
        label: 'Compute / ADAS',
        fields: [
            { key: 'lidar',           label: 'LIDAR',               type: 'boolean' },
            { key: 'radars',          label: 'Radar Units',         type: 'integer', unitless: true },
            { key: 'ultrasonics',     label: 'Ultrasonic Sensors',  type: 'integer', unitless: true },
            { key: 'cameras',         label: 'Cameras',             type: 'integer', unitless: true },
            { key: 'processing_chip', label: 'Processing Chip',     type: 'text' },
        ],
    },
    {
        key: 'infotainment',
        label: 'Infotainment',
        fields: [
            { key: 'android_auto',     label: 'Android Auto',       type: 'boolean' },
            { key: 'carplay',          label: 'CarPlay',            type: 'boolean' },
            { key: 'operating_system', label: 'Operating System',   type: 'text' },
            { key: 'supported_apps',   label: 'Supported Apps',     type: 'text' },
        ],
    },
    {
        // The Size chart draws from these (utils/vehicleProfile.js). Rear
        // overhang is not a field: it is length − wheelbase − front overhang,
        // and a second home for it could disagree with the other three.
        key: 'dimensions',
        label: 'Exterior Dimensions',
        fields: [
            { key: 'body_style',          label: 'Body Style',              type: 'enum',
              options: ['Sedan', 'Hatchback', 'Wagon', 'Crossover', 'SUV', 'Pickup', 'Van'],
              hint: 'The outline the Size chart draws.' },
            { key: 'length_in',           label: 'Length (in)',             type: 'number', unitGroup: 'dimension' },
            // Published widths mix the two: some count the mirrors, some not.
            // This one never does; the mirrors have their own field.
            { key: 'width_in',            label: 'Width, excl. Mirrors (in)', type: 'number', unitGroup: 'dimension', tableLabel: 'Width',
              hint: 'Body width without mirrors (or with them folded). A figure that counts the mirrors goes in Width incl. Mirrors.' },
            { key: 'width_mirrors_in',    label: 'Width incl. Mirrors (in)', type: 'number', unitGroup: 'dimension', tableLabel: 'Width w/ mirrors',
              hint: 'Overall width with the mirrors out.' },
            { key: 'height_in',           label: 'Height (in)',             type: 'number', unitGroup: 'dimension' },
            { key: 'wheelbase_in',        label: 'Wheelbase (in)',          type: 'number', unitGroup: 'dimension' },
            { key: 'front_overhang_in',   label: 'Front Overhang (in)',     type: 'number', unitGroup: 'dimension',
              hint: 'Front bumper to the center of the front wheel. Places the axles on the Size chart.' },
            { key: 'track_front_in',      label: 'Front Track (in)',        type: 'number', unitGroup: 'dimension',
              hint: 'Center of one front tire to the center of the other.' },
            { key: 'track_rear_in',       label: 'Rear Track (in)',         type: 'number', unitGroup: 'dimension',
              hint: 'Center of one rear tire to the center of the other.' },
            { key: 'ground_clearance_in', label: 'Ground Clearance (in)',   type: 'number', unitGroup: 'dimension' },
            { key: 'bed_length_in',       label: 'Truck Bed Length (in)',   type: 'number', unitGroup: 'dimension' },
        ],
    },
    {
        key: 'wheels',
        label: 'Wheels & Tires',
        fields: [
            { key: 'wheel_size_in', label: 'Wheel Size (in)', type: 'integer', unit: 'in' },
            { key: 'tire_size',     label: 'Tire Size',       type: 'text' },
        ],
    },
    {
        key: 'suspension',
        label: 'Suspension',
        fields: [
            { key: 'front_type',        label: 'Front Suspension Type',  type: 'text' },
            { key: 'rear_type',         label: 'Rear Suspension Type',   type: 'text' },
            { key: 'adaptive_damping',  label: 'Adaptive Damping',       type: 'boolean' },
            { key: 'adjustable_height', label: 'Adjustable Ride Height', type: 'boolean', tableLabel: 'Adj. ride height' },
        ],
    },
    {
        key: 'lighting',
        label: 'Lighting',
        fields: [
            { key: 'adaptive_headlights', label: 'Adaptive Headlights',       type: 'boolean', tableLabel: 'Adaptive lights' },
            { key: 'headlight_type',      label: 'Headlight Type',            type: 'enum',
              options: ['LED', 'Laser', 'Matrix LED', 'Pixel LED'] },
            { key: 'auto_high_beam',      label: 'Auto High Beam',            type: 'boolean' },
            { key: 'ambient_lighting',    label: 'Ambient Interior Lighting', type: 'boolean', tableLabel: 'Ambient lighting' },
        ],
    },
    {
        // key kept as 'charging' to preserve existing DB data
        key: 'charging',
        label: 'Battery & Charging',
        fields: [
            { key: 'battery_usable_kwh',          label: 'Battery Usable (kWh)',          type: 'number', unit: 'kWh' },
            { key: 'battery_nominal_voltage_v',   label: 'Battery Nominal Voltage (V)',   type: 'number', unit: 'V', tableLabel: 'Nominal voltage' },
            { key: 'max_dc_kw',                   label: 'Max DC Charge Rate (kW)',        type: 'number', unit: 'kW', better: 'higher', tableLabel: 'Max DC charge' },
            { key: 'max_ac_kw',                   label: 'Max AC Charge Rate (kW)',        type: 'number', unit: 'kW', better: 'higher', tableLabel: 'Max AC charge' },
            { key: 'charge_time_10_to_80_pct_min',label: 'Charge Time 10→80% (min)',       type: 'number', unit: 'min', better: 'lower', tableLabel: 'Charge 10→80%' },
            // For a maker that quotes only 20→80%: read as a 10→80% time by
            // CHARGE_10_80_PER_20_80 where 10→80% is blank (vehicleTable.js).
            { key: 'charge_time_20_to_80_pct_min',label: 'Charge Time 20→80% (min)',       type: 'number', unit: 'min', better: 'lower', tableLabel: 'Charge 20→80%' },
            { key: 'charge_port',                 label: 'Charge Port',                   type: 'enum',
              options: ['NACS', 'CCS1', 'CHAdeMO', 'Type 2'] },
            { key: 'v2l',                         label: 'Vehicle-to-Load (V2L)',          type: 'boolean', tableLabel: 'V2L' },
            // V2H and V2G are separate answers: a car can power a house through
            // a bidirectional wallbox without being allowed to export to the grid.
            { key: 'v2h',                         label: 'Vehicle-to-Home (V2H)',          type: 'boolean', tableLabel: 'V2H' },
            { key: 'v2g',                         label: 'Vehicle-to-Grid (V2G)',          type: 'boolean', tableLabel: 'V2G' },
            { key: 'plug_and_charge',             label: 'Plug & Charge',                  type: 'boolean' },
            // Whether the car can use Superchargers without an adapter or an
            // account workaround. The charge port alone does not say: a NACS
            // port arrived before access on some cars, and access before the
            // port on others.
            { key: 'native_supercharger_access',  label: 'Native Supercharger Access',     type: 'boolean', tableLabel: 'Supercharger access' },
            // The VEHICLE's answer (#352). Its electrical platform provides one
            // (platforms.js PLATFORM_PROVIDES) when this is blank, and a value set
            // here wins: a Taycan's booster was optional, so the platform's
            // answer is not every Taycan's. Stored as the label, like every enum.
            { key: 'dc_400v_charging',            label: '400 V Support',                  type: 'enum',
              options: DC_400V_CHARGING.map(m => m.label), tableLabel: '400 V support',
              hint: 'How the car charges from a 400 V DC fast charger, if it can: native (a 400 V pack), a DC booster, motor boost, a split pack, or not at all. It decides whether an 800 V car can use older DC fast chargers, and Tesla Superchargers installed before V4 (mid-2026). Its electrical platform provides it unless the vehicle sets its own.' },
            // Per vehicle, not provided by the platform: it changed by model
            // year within one platform (early and later E-GMP).
            { key: 'max_dc_400v_kw',              label: 'Max DC on 400 V (kW)',           type: 'number', unit: 'kW', better: 'higher',
              tableLabel: 'Max DC on 400 V',
              hint: 'The fastest DC charge rate the car reaches on a 400 V charger, which on an 800 V car is usually well below its peak. It varies by model year on one platform: early E-GMP cars reach about 80 kW and later ones about 150 kW; an early Taycan about 50 kW. Few boosters pass 200 kW; the Lucid Gravity, which boosts through its rear motor, is rated up to 225 kW. A split pack is usually limited by current, to 400–500 A.' },
            // Per vehicle, never the platform's list: a Mach-E is NMC or LFP, not
            // both. The platform's chemistries are offered as suggestions in the
            // spec editor and never fill this in.
            { key: 'battery_chemistry',           label: 'Battery Chemistry',              type: 'enum',
              options: CHEMISTRIES, tableLabel: 'Chemistry' },
            // "None" is an answer — the car cannot warm its battery for a
            // charging stop — and blank is "not recorded". The two must never
            // be collapsed, so None is an option and not the empty value.
            { key: 'preconditioning',             label: 'Battery Preconditioning',        type: 'enum',
              options: ['None', 'Manual', 'Automatic (nav-triggered)', 'Both'], tableLabel: 'Preconditioning' },
            { key: 'heat_pump',                   label: 'Heat Pump',                      type: 'boolean' },
            // What a PARKED car loses to its own electronics, sleep modes and
            // security features. Cost & Time takes it only while the car is
            // parked and falls back to the site's figure (1% a day) when blank.
            // Cars run about 0–3% a day. The note says where the figure came
            // from and how the car was set up (Sentry, Gear Guard, sleep).
            { key: 'phantom_drain_pct_day',       label: 'Phantom Drain (% per day)',      type: 'number', unit: '%',
              better: 'lower', tableLabel: 'Phantom drain',
              hint: 'The share of the battery the car loses in a day while parked: its electronics, sleep modes and security features, not driving or charging. About 0–3% a day. Cost & Time uses it for this car; blank uses the site default.' },
            { key: 'phantom_drain_note',          label: 'Phantom Drain — Source & Setup', type: 'text', tableLabel: 'Drain source',
              hint: 'Where the figure came from, over how many parked hours, and the settings behind it (Sentry, Gear Guard, sleep mode, cabin overheat).' },
        ],
    },
    {
        key: 'towing',
        label: 'Towing & Payload',
        fields: [
            { key: 'towing_capacity_lbs', label: 'Towing Capacity', type: 'number', better: 'higher', unitGroup: 'weight' },
            { key: 'payload_lbs',         label: 'Payload',         type: 'number', better: 'higher', unitGroup: 'weight' },
        ],
    },
    {
        // Years and miles each, because a warranty ends at whichever comes
        // first and the two do not rank the same way across makers.
        key: 'warranty',
        label: 'Warranty',
        fields: [
            { key: 'battery_years', label: 'Battery Warranty (years)', type: 'integer', unit: 'yr', better: 'higher', tableLabel: 'Battery warranty' },
            { key: 'battery_miles', label: 'Battery Warranty Distance', type: 'integer', better: 'higher', unitGroup: 'distance', tableLabel: 'Battery mileage' },
            { key: 'basic_years',   label: 'Basic Warranty (years)',   type: 'integer', unit: 'yr', better: 'higher', tableLabel: 'Basic warranty' },
            { key: 'basic_miles',   label: 'Basic Warranty Distance',  type: 'integer', better: 'higher', unitGroup: 'distance', tableLabel: 'Basic mileage' },
        ],
    },
    {
        // For a vehicle with no EPA label — not certified yet, or never sold in
        // the US (#324). An EPA label always wins over it, and Data Checks lists
        // a vehicle carrying both. Stored in miles, like every distance here.
        key: 'range',
        label: 'Range',
        fields: [
            { key: 'expected_epa_mi',    label: 'Expected EPA Range',          type: 'number', unitGroup: 'distance', tableLabel: 'Expected range' },
            { key: 'expected_epa_basis', label: 'Expected EPA Range — Basis', type: 'enum',
              options: ['Manufacturer', 'Independent test'] },
        ],
    },
    {
        key: 'interior',
        label: 'Interior & Comfort',
        fields: [
            { key: 'seating',                  label: 'Seating Capacity',            type: 'integer', unitless: true },
            { key: 'cargo_cuft',               label: 'Cargo Volume (cu ft)',          type: 'number', unitGroup: 'volume' },
            { key: 'frunk_cuft',               label: 'Frunk Capacity (cu ft)',        type: 'number', unitGroup: 'volume' },
            { key: 'max_cargo_cuft',           label: 'Max Cargo, Seats Flat (cu ft)', type: 'number', unitGroup: 'volume', tableLabel: 'Max cargo' },
            { key: 'screen_size_in',           label: 'Head Unit Screen Size (in)',    type: 'number', unit: 'in', tableLabel: 'Screen size' },
            { key: 'hud',                      label: 'Heads-Up Display (HUD)',       type: 'boolean', tableLabel: 'HUD' },
            { key: 'front_heated_seats',       label: 'Front Heated Seats',           type: 'boolean', tableLabel: 'Front seat heating' },
            { key: 'front_ventilated_seats',   label: 'Front Ventilated Seats',       type: 'boolean', tableLabel: 'Front seat cooling' },
            { key: 'rear_heated_seats',        label: 'Rear Heated Seats',            type: 'boolean', tableLabel: 'Rear seat heating' },
            { key: 'heated_steering_wheel',    label: 'Heated Steering Wheel',        type: 'boolean', tableLabel: 'Heated wheel' },
            { key: 'sound_system_speakers',    label: 'Sound System Speakers',        type: 'integer', unitless: true, tableLabel: 'Speakers' },
            { key: 'sound_system_watts',       label: 'Sound System Watts',           type: 'integer', unit: 'W', tableLabel: 'Audio power' },
        ],
    },
];

/**
 * Normalize a custom field key for consistent storage and comparison:
 * trim whitespace, lowercase, collapse internal whitespace runs to underscores.
 * e.g. "  Gear Ratio  " → "gear_ratio"
 */
export function normalizeCustomKey(raw) {
    return raw.trim().toLowerCase().replace(/\s+/g, '_');
}

/**
 * Format a stored custom key for display:
 * replace underscores with spaces, title-case each word.
 * e.g. "gear_ratio" → "Gear Ratio"
 */
export function formatCustomKey(key) {
    return key
        .replace(/_/g, ' ')
        .replace(/\b\w/g, c => c.toUpperCase());
}
