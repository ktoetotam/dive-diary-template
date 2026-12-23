// Sample dives shown until real ones exist. All flagged demo=1, removed by clear_samples.
// Text is authored illustration, not a real log.
export const SAMPLE_SITES = [
  { name: "The Blue Hole", lat: 28.5722, lng: 34.5376, country: "Egypt", region: "Dahab, Red Sea", description: "Sinkhole in the reef flat north of Dahab. Entry through the Bells, exit across the saddle." },
  { name: "Shark & Yolanda Reef", lat: 27.7275, lng: 34.2583, country: "Egypt", region: "Ras Mohammed, Red Sea", description: "Twin reef pinnacles at the tip of Sinai, with the scattered cargo of the Yolanda on the plateau." },
  { name: "Barracuda Point", lat: 4.1166, lng: 118.6303, country: "Malaysia", region: "Sipadan, Celebes Sea", description: "Wall and point on the north-east corner of Sipadan, known for the barracuda tornado." },
  { name: "Cape Kri", lat: -0.5560, lng: 130.6858, country: "Indonesia", region: "Raja Ampat", description: "Sloping reef off Kri Island; record-holding fish diversity." },
  { name: "Palancar Gardens", lat: 20.3290, lng: -87.0270, country: "Mexico", region: "Cozumel", description: "Coral buttresses on a gentle drift along the south-west of Cozumel." },
  { name: "Medes Islands — Dofí Nord", lat: 42.0488, lng: 3.2250, country: "Spain", region: "Costa Brava", description: "Protected marine reserve off L'Estartit; groupers that no longer fear divers." },
  { name: "Maaya Thila", lat: 4.0880, lng: 72.8650, country: "Maldives", region: "Ari Atoll", description: "Small round thila inside the atoll; whitetips circle it at dusk." },
];

export const SAMPLE_DIVES = [
  {
    date: "2025-03-14", time_in: "09:20", site: "The Blue Hole", title: "Bells to Blue Hole",
    duration_min: 48, max_depth_m: 27.4, avg_depth_m: 14.2, water_temp_c: 22, visibility_m: 30,
    gas: "Air", start_bar: 200, end_bar: 60, tank: "12 L alu", weight_kg: 6, suit: "5 mm", entry: "Shore",
    buddy: "Lena", guide: "Mahmoud", current: "None", rating: 5,
    notes: "Entered through the Bells chimney and dropped along the wall to the arch, light falling through it like a cathedral window. Pygmy sweepers packed in the cracks. Out on the saddle a big Napoleon wrasse followed us for minutes, and a lionfish hunted under the overhang. A cloud of sea goldies over the whole reef top.",
    profile: [[0,0],[3,12],[6,22],[9,27.4],[14,24],[20,18],[26,14],[32,12],[38,9],[43,5],[45,5],[48,0]],
  },
  {
    date: "2025-03-16", time_in: "08:05", site: "Shark & Yolanda Reef", title: "Drift over the toilets",
    duration_min: 55, max_depth_m: 24.1, avg_depth_m: 15.0, water_temp_c: 23, visibility_m: 25,
    gas: "Nitrox 32", o2_pct: 32, start_bar: 210, end_bar: 70, tank: "12 L alu", weight_kg: 6, suit: "5 mm", entry: "Boat", boat: "MY Blue Spirit",
    buddy: "Lena", current: "Moderate, north", rating: 5,
    notes: "Drift along Shark Reef with a schooling wall of bigeye trevally and batfish hanging in the blue. Crossed to the Yolanda wreckage where the toilets sit in the sand. A hawksbill turtle was feeding on soft coral, a bluespotted ribbontail ray buried under a table coral. Ended in the shallows with Red Sea anemonefish.",
  },
  {
    date: "2025-08-02", time_in: "07:10", site: "Barracuda Point", title: "The tornado",
    duration_min: 52, max_depth_m: 21.0, avg_depth_m: 13.5, water_temp_c: 29, visibility_m: 20,
    gas: "Air", start_bar: 200, end_bar: 50, weight_kg: 4, suit: "3 mm", entry: "Boat",
    buddy: "Tom", guide: "Azlan", current: "Strong at the point", rating: 5,
    notes: "Hooked in at the point and the barracuda formed a spinning tornado above us. Whitetip reef sharks resting on the sand, a dozen green sea turtles along the wall, bumphead parrotfish crunching coral in a herd. Giant trevally hunting the edge of the school.",
  },
  {
    date: "2025-08-05", time_in: "15:40", site: "Cape Kri", title: "Fish soup",
    duration_min: 61, max_depth_m: 18.6, avg_depth_m: 10.8, water_temp_c: 29, visibility_m: 15,
    gas: "Nitrox 32", o2_pct: 32, weight_kg: 4, suit: "3 mm", entry: "Boat",
    buddy: "Tom", current: "Mild", rating: 4,
    notes: "Unreal density. Fusiliers streaming past, sweetlips under every bommie, a wobbly ornate ghost pipefish next to a crinoid. Found a pygmy seahorse on a sea fan at 17 m thanks to the guide. Blacktip reef sharks in the shallows at the end.",
  },
  {
    date: "2025-10-19", time_in: "10:30", site: "Palancar Gardens", title: "Lazy drift, Cozumel",
    duration_min: 58, max_depth_m: 19.8, avg_depth_m: 12.1, water_temp_c: 28, visibility_m: 35,
    gas: "Air", weight_kg: 4, suit: "3 mm", entry: "Boat", operator: "Local shop",
    buddy: "Lena", current: "Gentle drift", rating: 4,
    notes: "Easy drift past the coral buttresses. Queen angelfish, stoplight parrotfish, a resting nurse shark in a swim-through, a green moray peering out. A spotted eagle ray flew past in the blue near the end.",
  },
  {
    date: "2026-06-21", time_in: "11:15", site: "Medes Islands — Dofí Nord", title: "Groupers of the Medes",
    duration_min: 46, max_depth_m: 28.2, avg_depth_m: 16.4, water_temp_c: 18, visibility_m: 12,
    gas: "Air", start_bar: 220, end_bar: 70, tank: "15 L steel", weight_kg: 10, suit: "7 mm + hood", entry: "Boat",
    buddy: "Marc", current: "None", rating: 4,
    notes: "Cold thermocline at 20 m. Dusky groupers everywhere, big and curious. A Mediterranean moray in the rocks, salema schooling in the shallows, a common octopus that changed colour twice. Red coral in the overhangs and lots of nudibranchs on the walls.",
    profile: [[0,0],[2,10],[5,20],[8,28.2],[13,26],[18,22],[24,17],[30,12],[36,8],[41,5],[44,5],[46,0]],
  },
  {
    date: "2026-11-08", time_in: "17:20", site: "Maaya Thila", title: "Dusk at Maaya",
    duration_min: 50, max_depth_m: 26.0, avg_depth_m: 15.7, water_temp_c: 29, visibility_m: 22,
    gas: "Nitrox 30", o2_pct: 30, weight_kg: 4, suit: "3 mm", entry: "Boat",
    buddy: "Lena", guide: "Ibrahim", current: "Moderate", rating: 5,
    notes: "Dusk dive. Whitetip reef sharks hunting around the thila, a giant moray out of its hole, frogfish on the pinnacle. Torch light picked up a Spanish dancer on the way up.",
  },
];
