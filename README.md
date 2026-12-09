# Chimeglass: The Hidden Spectrum

A self-contained, original HTML5 Canvas optical puzzle game. Help an apprentice clockmaker reveal hidden stress lines and stabilise enchanted glass bridges before the mechanism overheats.

## Run locally

Open `index.html` in a modern browser. No build step, backend, installation, or external game assets are required. The game also works on static hosting.

## Play

- **A / D**, any **arrow key**, or **Q / E** — rotate the selected filter in 15° steps.
- **Click a neighboring filter** — travel along its walkway. In the Cuckoo Chamber, a moving weight periodically blocks certain walkways; wait until it passes.
- **Space** — lock the selected filter when its colored needle matches the gold target tick.
- **P / Esc** — pause or resume.
- **R** — restart the current level.
- **M** — toggle sound. The title screen and pause menu also have a sound button.

Pressure rises with each filter turn (and each trip in the second chamber) and vents while you wait. The active span's integrity is shown in the HUD; confirming a misaligned filter strains it, and four bad confirmations will fracture it. A bridge stabilises only after both of its filters are correctly aligned and confirmed. Stabilise every bridge to advance and win.

## The two chambers

1. **The Clockmaker's Lesson** — one bridge, two filters, a generous pressure limit, and no moving obstacles.
2. **The Cuckoo Chamber** — three bridges, faster pressure, a linked route of six optical stations, and two unsynchronised moving weights that temporarily close walkways.

All artwork and sound effects are generated locally in Canvas and Web Audio. No external runtime dependencies are used.
