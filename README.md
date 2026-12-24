# LogicLab DSD
### Interactive Digital System Design Studio, K-Map Visualizer & Circuit Simplifier

[![Launch Simulation](https://img.shields.io/badge/Live_Simulation-Launch_LogicLab_DSD-2563eb?style=for-the-badge)](https://mohaimen00.github.io/LogicLab_DSD/)
[![Institution](https://img.shields.io/badge/Al--Naji_University-Cyber_Security_Engineering-0f172a?style=for-the-badge)](https://github.com/Mohaimen00/LogicLab_DSD)
[![VHDL Standard](https://img.shields.io/badge/VHDL_Export-IEEE_STD__LOGIC__1164-059669?style=for-the-badge)](#6-ieee-1164-vhdl--testbench-export)

> **Try it online:** **[Launch LogicLab DSD Live Simulation](https://mohaimen00.github.io/LogicLab_DSD/)** — runs directly in your browser with zero setup or installation.

**LogicLab DSD** is a browser-based Digital System Design (DSD) CAD studio for building, simulating, minimizing, and exporting combinational logic circuits. Schematic capture, Boolean algebra, Truth Tables, Karnaugh Maps, waveforms, and multi-style VHDL designs & testbenches stay synchronized in one resizable workspace.

---

## Project & Academic Information

| Field | Details |
| :--- | :--- |
| **Live Simulation** | **[Launch LogicLab DSD Live Simulation](https://mohaimen00.github.io/LogicLab_DSD/)** |
| **Source Code** | **[LogicLab DSD GitHub Repository](https://github.com/Mohaimen00/LogicLab_DSD)** |
| **University** | Al-Naji University |
| **Department** | Department of Cyber Security Engineering |
| **Prepared By** | Mohaimen Mohammed Fakhri (**[@Mohaimen00](https://github.com/Mohaimen00)**) |

---

## Core Features

| Module | Summary |
| :--- | :--- |
| **Circuit Board** | Interactive CAD canvas with toggle switches (`A`–`D`), LEDs, `7-SEG` display, `2–4` input logic gates, and a draggable split-pane divider |
| **Equation Parser** | Converts plain words (`AND`, `OR`, `XOR`, `NOT`) and symbols (`+`, `·`, `'`, `⊕`) into circuits or truth tables |
| **Truth Table** | Bidirectional $2^N$ table—click rows to test inputs on the board or click output bits to cycle `0 → 1 → X` (don't-care) |
| **Karnaugh Maps** | Interactive 1–4 variable Gray-code K-Maps with don't-care (`X`) grouping, textbook wrap-around loops, and overlap dots |
| **Minimizer** | Exact Quine–McCluskey (with don't-cares) + `XOR`/`XNOR` factoring & shared sub-circuit synthesis across 6 gate styles with hover-to-trace schematics |
| **Waveform Viewer** | Digital square-wave timing diagram (`10 ns/step`) with time-slice probing and live playback |
| **VHDL Export** | One-click download of IEEE 1164 `design.vhd` (**Dataflow**, **Behavioral**, and compact **Structural**) plus self-checking `testbench.vhd` |
| **Save & Exports** | Automatic browser autosave, `.json` project Save/Load, and crisp 2× `PNG` exports for Board, Minimized Schematic, K-Map (with colored term chips & exact grouping shapes), and Waveform |

### 1. Interactive Combinational Circuit Board
* **Complete Gate & I/O Library:** Place toggle `INPUT` switches (`A`–`D`), `OUTPUT` LEDs, a modular **`7-SEG`** display (`a`–`g` pins), and standard gates (`AND`, `OR`, `NOT`, `NAND`, `NOR`, `XOR`, `XNOR`).
* **Multi-Input Gates (`2–4` Inputs):** Switch between `2-In`, `3-In`, and `4-In` in the palette bar to place multi-input gates or resize selected gates live.
* **Smart Wiring, Magnet Snapping & Gestures:** Orthogonal auto-routing with solder junction dots, magnetic pin snapping (nearby compatible pins glow green during wiring) and grid/neighbor alignment guides while dragging—**hold `Ctrl`** to temporarily deactivate magnet & grid snapping. Also includes feedback loop protection, a draggable split-pane divider, two-finger trackpad pan & pinch-to-zoom, 2-finger touch pinch-zoom, `Fit` zoom, `Undo`/`Redo` (`Ctrl+Z` / `Ctrl+Y`), `Ctrl+A`/`C`/`V`/`D`, box-select (`Ctrl/Shift + Drag`), quick delete (`Ctrl + Right Click` on parts or wires, or `Del`), reload example (`↻`), and **Dark** / **Light** themes.

### 2. Natural Boolean Equation Parser
* Supports readable keywords (`AND`, `OR`, `NOT`, `NAND`, `NOR`, `XOR`, `XNOR` in any case), symbolic notation (`+`, `·`, `*`, `'`, `!`, `~`, `^`, `⊕`), optional `F =` prefix, and renamed board input labels with a live preview.
* Press **`Enter`** (or **Draw Equation**) to construct the exact gate network on the board; press **`Shift+Enter`** (or **Fill Table**) to evaluate directly into the Truth Table and K-Map.

### 3. Bidirectional Truth Table & Interactive K-Maps
* Click any row in the **Truth Table** to apply those inputs to the Circuit Board and `7-SEG` display, or click any output cell to cycle `0 → 1 → X` (don't-care). For BCD `7-SEG` circuits, a one-click **`Mark 10–15 as X (BCD)`** helper marks invalid BCD states as don't-cares.
* **Textbook K-Maps:** Supports **SOP (1s)** and **POS (0s)** grouping with don't-care (`X`) expansion, distinct colored loops, open wrap-around edges, overlap dots, and hover-to-highlight term chips.

### 4. Smart Logic Minimization, 6 Gate Styles & Hover Tracing
* Combines exact Quine–McCluskey minimization with automatic **`XOR` / `XNOR` parity factoring** and **multi-output sub-expression sharing** (reducing a Full Adder to just 5 gates), comparing original board gate count against minimized gate count.
* Renders a textbook vertical bus-rail schematic (`A`, `A'`, `B`, `B'`, …) with non-overlapping routing channels, **interactive live simulation** (click any input badge to toggle `0`/`1` and light up active rails, wires, and output LEDs), and **hover-to-trace highlighting** (hovering over any gate dims unrelated paths and illuminates its full upstream fan-in cone back to the input rails).
* Displays the minimized Boolean equation **matched to the selected minimization method** (e.g., `⊕` parity form for Minimized, NAND/NOR forms, or SOP/POS).
* Synthesize minimized circuits onto the board using 6 gate styles:
  1. **Minimized (Fewest Gates) — *Default*** (full gate library + `XOR`/`XNOR` factoring + shared sub-circuits)
  2. **Minimized (2-Input Only)** (`XOR`/`XNOR` factoring + shared sub-circuits restricted to 2-input gates)
  3. **2-Input Gates (SOP / POS)**
  4. **2-4 Input Gates (SOP / POS)**
  5. **NAND Gates Only**
  6. **NOR Gates Only**

### 5. Waveform Timing Diagram, Unit-Delay & Hazard Detection
* Plots Binary digital square waves for all inputs and outputs across every input combination (`10 ns` per step).
* Switch to **`Delay 1ns`** to simulate `1 ns/gate` unit propagation delay and automatically highlight **static-1**, **static-0**, and **dynamic hazards (glitches)**.
* Click any time slice or press **`▶ Play`** to step through cycles and drive the Circuit Board live.

### 6. IEEE 1164 VHDL & Testbench Export
* Generates clean **`design.vhd`** across three modeling styles—**Dataflow** (`Boolean <=`, `when / else`, `with / select`), **Behavioral** (`if / else`, `case / when`), and self-contained **Structural** (synthesized from either the **Minimized** circuit or **Board Circuit**)—alongside an exhaustive self-checking **`testbench.vhd`** (`tb_logiclab_design`) with `assert` verification for every input vector.

### 7. Project Persistence & Lab-Report Exports
* **Autosave & JSON Projects:** Changes autosave automatically in `localStorage`. Use **`Save`** / **`Load`** in the top bar to export or restore validated `.json` circuit files (including custom truth tables and don't-cares).
* **2× PNG Lab-Report Figures:** Export crisp, theme-matched high-DPI **`PNG`** figures directly from the Circuit Board, Minimized Schematic, K-Map (including colored equation chips and exact rounded/open wrap-around grouping shapes), and Waveform views.

### 8. Built-In Examples
Load 5 ready-made circuits from the top dropdown: **Redundant 6-Gate Circuit**, **Half Adder**, **Full Adder**, **2-to-1 Multiplexer**, and **BCD to 7-Segment Decoder**.

---

## Current Limitations

To keep simulation instant and aligned with introductory Digital System Design coursework, LogicLab DSD currently has the following boundaries:

| Limitation | Details |
| :--- | :--- |
| **Maximum of 4 Inputs (`A`–`D`)** | Circuits and tables support 1 to 4 input variables (up to 16 rows) so K-Maps remain readable on screen and exact minimization runs instantaneously. |
| **Combinational Logic Only** | Sequential components (flip-flops, latches, clocks, counters, registers) and feedback wire loops are not supported. |
| **Binary Board Simulation (`X` in Spec/Analysis)** | Don't-care (`X`) conditions are supported in Truth Tables, K-Maps, minimization, Waveforms, and VHDL export (`-` literal / skipped testbench asserts). Physical Circuit Board gates simulate strict `0`/`1`, and high-impedance (`Z`) states are not supported. |
| **Simplified Gate Delay Model** | The Waveform viewer supports both **Ideal (zero-delay)** and **Unit-Delay (`1 ns/gate`)** simulation with static/dynamic hazard detection; physical transistor, load capacitance, and wire RC delays are not modeled. |

---

## Getting Started

* **Run Online:** Click **[Launch LogicLab DSD Live Simulation](https://mohaimen00.github.io/LogicLab_DSD/)** to start immediately in your browser.
* **Run Locally:** Because LogicLab DSD uses zero-build native ES modules, serve the folder over HTTP (e.g., `python3 -m http.server` or VS Code Live Server) and open `index.html`. Open `tests/runner.html` (or run `node tests/logic.test.mjs`) to execute the pure logic unit tests.

## Project Structure

```text
LogicLab_DSD/
├── index.html          # App shell & modals
├── styles.css          # Light & dark CAD themes
├── js/
│   ├── constants.js    # Node dimensions, colors, VHDL reserved words
│   ├── utils.js        # 3-valued bit helpers, geometry & gate logic
│   ├── qm.js           # Exact Quine–McCluskey minimizer (with don't-cares)
│   ├── parser.js       # Natural-word & symbolic Boolean equation parser
│   ├── optimizer.js    # XOR/XNOR factoring, CSE & 6 gate styles
│   ├── vhdl.js         # Dataflow, Behavioral & Structural VHDL generator
│   ├── svg-shapes.js   # Gate symbols, 7-SEG SVG & K-Map geometry
│   ├── state.js        # State, undo/redo, DAG evaluator & analysis engine
│   ├── renderers.js    # Board, Table, K-Map, Minimized, Waveform & VHDL UI
│   ├── persistence.js  # Autosave, JSON Save/Load & SVG/2× PNG exporters
│   └── main.js         # Entry point, presets, gestures & event bindings
└── tests/
    ├── logic.test.mjs  # Pure ES module test suite (browser & Node)
    └── runner.html     # Browser test runner
```
