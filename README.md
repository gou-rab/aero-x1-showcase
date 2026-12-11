# AERO-X1 // Autonomous Core

A scroll-driven, Apple-style **exploded-view 3D product showcase** for a fictional autonomous inspection drone. You scroll, the camera orbits the procedurally built drone, the drone comes apart into its sub-assemblies, spec callouts pulled from a database fade in, and then it snaps back together next to a lead-capture form.

**Stack:** Vite · React 19 · Three.js · @react-three/fiber · @react-three/drei · @react-three/postprocessing · GSAP ScrollTrigger · Supabase · Tailwind CSS v4 · lucide-react
<img src="images/<img width="947" height="482" alt="Screenshot 2026-12-12 004840" src="https://github.com/user-attachments/assets/ce3fb0e0-f2a9-467e-b6a2-e0b6ddf75833" />
" alt="Demo" width="500">

Live Link for testing : "https://aero-x1-showcase-1.onrender.com"
---

## Features

| | |
|---|---|
| **Procedural 3D model** | Built entirely from grouped meshes: beveled extruded shells, `meshPhysicalMaterial` with clearcoat, a glass LiDAR dome with a spinning emitter, a PCB compute core with a heatsink, a battery pack, motors and spinning props. Nothing to download. |
| **Photoreal rendering** | Lighting and reflections come from real 360° HDR photographs. Soft shadows, ambient occlusion (N8AO), bloom on the LEDs and ACES filmic tone mapping finish the image. Surfaces use canvas-generated textures: brushed metal, carbon fibre, a printed circuit board, a printed battery label and a laser-etched logo. The LiDAR dome is refractive glass. |
| **Real-world backdrops** | Inspect mode can place the drone in a **Hangar**, at a **Bridge** inspection site, in a **Workshop**, or in the dark **Studio**. Each backdrop is a real photo that is also the light source, so reflections match the place. |
| **Scroll choreography** | One scrubbed GSAP timeline over a 500vh track drives the camera orbit (120°), the downward tilt, rim-light intensity, the staged explode, callout visibility and reassembly. |
| **Live spec callouts** | drei `<Html>` callouts with animated leader lines, anchored to the separated parts. The text comes from the Supabase `product_specs` table, so you can edit it without rebuilding. |
| **Lead capture** | A glassmorphic "Request Technical Demo" modal with validation, a honeypot field, loading and confirmation states. It inserts into `demo_requests`. |
| **Graceful fallback** | No env vars, a paused project or a network failure never breaks rendering. Specs fall back to local defaults and the form shows a clearly labelled simulated confirmation. |
| **Inspect mode** | `OrbitControls` with auto-rotate until you grab it, an Explode / Assemble slider and a backdrop picker. |
| **Finish customizer** | Stealth Matte Black, Raw Titanium and Solar Amber. The PBR material eases between them, and the chosen finish pre-fills the demo form. |
| **Performance** | `dpr` clamped to `[1, 2]`. `PerformanceMonitor` drops to a lighter mode on slow devices (lower resolution, no ambient occlusion). Each HDRI is a code-split chunk of about 150–230 kB, loaded only when used. The environment renders once, and React never re-renders in the animation loop. |

## Architecture

```
src/
├── App.jsx                     State orchestration: mode, finish, explode slider, specs
├── main.jsx
├── index.css                   Tailwind v4 theme, glass utilities, callout + slider styles
├── data/defaults.js            Fallback specs, finishes (PBR targets), project types, phases
├── lib/supabaseClient.js       Safe client, 6 s fetch timeout, fetchProductSpecs, submitDemoRequest
├── lib/proceduralTextures.js   Canvas-drawn brushed metal, carbon fibre, PCB, battery label, etching
└── components/
    ├── SceneCanvas.jsx         Canvas, shadows, HDRI environments/backdrops, post-processing, camera Director, ScrollTrigger
    ├── HardwareModel.jsx       Procedural drone + optional .glb loader, explode layout, spec callouts
    └── HudOverlay.jsx          500vh scroll track, narrative panels, HUD, demo modal
supabase/schema.sql             Tables, RLS policies, grants, seed rows
```

**How the animation is wired.** GSAP never touches three.js objects. The ScrollTrigger timeline tweens a plain object (`orbit`, `height`, `distance`, `rim`, `explode`, `annotations`…). Inside the canvas, a `<Director>` reads that object every frame. It eases the camera and lights and writes a shared `motion` ref, and `HardwareModel` reads `motion` to position its parts. The HTML panels use a second timeline with the same trigger, start, end and scrub, so text and 3D stay in sync. Inspect mode switches the `motion` source from the scroll timeline to the slider.

**Scroll map** (fraction of total scroll):

| Range | Chapter | What happens |
|---|---|---|
| 0 – 0.20 | Reveal | Idle levitation; the hero title fades as scrolling starts |
| 0.20 – 0.45 | Orbit | 120° orbit, the camera rises and tilts down, rim lights swell |
| 0.45 – 0.75 | Explode | Staged separation along local Y/Z axes, arms push outward |
| 0.75 – 0.90 | Specs | Three callouts with leader lines draw in |
| 0.90 – 1.00 | Assemble | Parts snap back together, the drone faces forward, CTA appears |

## Local development

```bash
npm install
cp .env.example .env      # optional: the site runs in demo mode without it
npm run dev
```

Node 20.19+ is required (Vite 8).

## Supabase setup

1. Create a project at [supabase.com](https://supabase.com) (the free tier is enough).
2. Open **SQL Editor → New query**, paste the whole of `supabase/schema.sql` and click **Run**. This creates:
   - `product_specs`: public **SELECT** on active rows, seeded with 3 callouts (`lidar`, `core`, `battery`).
   - `demo_requests`: public **INSERT only** (no read, update or delete), with column-level grants and CHECK constraints that mirror the client-side validation.
3. Go to **Project Settings → API** and copy the **Project URL** and the **anon public** key into `.env`:

   ```env
   VITE_SUPABASE_URL=https://abcd1234.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJhbGciOi...
   ```

4. Restart `npm run dev`. The top-right pill changes from **Demo data** to **Live specs**.

**Editing specs:** change rows in **Table Editor → product_specs** and reload the page. `anchor` must stay `lidar`, `core` or `battery`. Set `is_active = false` on a row to fall back to the built-in text for that callout.

**Reading leads:** open **Table Editor → demo_requests**. The anon key cannot read this table on purpose.

> The anon key is designed to be public. Your data is protected by Row Level Security, not by hiding the key. Never put the `service_role` key in a `VITE_` variable.

## Swapping in your own `.glb`

`HardwareModel.jsx` documents this at the top. In short:

1. Export the model about 4 units wide, centred, facing +Z. Name the explodable children `Lidar`, `ShellTop`, `Optics`, `ComputeCore`, `Battery` and `ShellBottom`, and give finish-able materials a name containing `Chassis`.
2. Compress it: `npx gltf-transform optimize in.glb aero-x1.glb --compress draco`
3. Put it in `/public` and set `VITE_MODEL_URL=/aero-x1.glb`, or upload it to a public Supabase Storage bucket and use its public URL.

If the file fails to load, the procedural model renders instead.

## Deploying to Render (Static Site)

1. Push this repo to GitHub.
2. In [Render](https://render.com), choose **New → Static Site** and connect the repo.
3. Settings:
   | Field | Value |
   |---|---|
   | Build Command | `npm ci && npm run build` |
   | Publish Directory | `dist` |
4. Open the **Environment** tab and add:
   | Key | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | your project URL |
   | `VITE_SUPABASE_ANON_KEY` | your anon public key |
   | `NODE_VERSION` | `22` |
   | `VITE_MODEL_URL` | *(optional)* |
5. Click **Create Static Site**.

Vite inlines `VITE_*` variables **at build time**. If you add or change them later, start **Manual Deploy → Clear build cache & deploy**; a restart alone does not pick them up.

The site is a single page, so it needs no rewrite rules.

## Troubleshooting

- **Pill still says "Demo data"**: check that the env vars are set (and redeploy on Render), that `schema.sql` ran, and that the project isn't paused. Free projects pause after a week of inactivity; restore it from the dashboard.
- **Form says "database could not be reached"**: the project is paused or offline. Requests are not stored in that state, and the confirmation says so.
- **Blank canvas**: the browser has WebGL disabled. Check `chrome://gpu`.

## Credits

- HDR environment photographs: [Poly Haven](https://polyhaven.com) (CC0), via [`@pmndrs/assets`](https://github.com/pmndrs/assets).
- For sharper backgrounds, download a 2K `.hdr` from Poly Haven into `/public` and add it to `HDRI_LOADERS` in `SceneCanvas.jsx` as `() => Promise.resolve({ default: '/your-file.hdr' })`.

## License

MIT. AERO-X1 is a fictional product made for portfolio use.
