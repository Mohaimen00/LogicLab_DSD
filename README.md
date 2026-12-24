<div align="center">

# LogicLab DSD

### Interactive Digital System Design Studio, K-Map Visualizer & Circuit Simplifier

[![Live Simulation](https://img.shields.io/badge/Live_Simulation-Launch_App-2563eb?style=for-the-badge)](https://mohaimen00.github.io/LogicLab_DSD/)
[![Zero-Build ES Modules](https://img.shields.io/badge/Stack-Zero--Build_ES_Modules-f59e0b?style=for-the-badge)](#project-structure)
[![VHDL Standard](https://img.shields.io/badge/VHDL-IEEE_STD__LOGIC__1164-059669?style=for-the-badge)](#6-ieee-1164-vhdl--testbench-export)
[![Al-Naji University](https://img.shields.io/badge/Al--Naji_University-Cyber_Security_Engineering-0f172a?style=for-the-badge)](#project--academic-information)

<p>
  <a href="#core-capabilities">Features</a> •
  <a href="#visual-tour">Visual Tour</a> •
  <a href="#print-ready-2-png-exports">Print-Ready Exports</a> •
  <a href="#how-it-works">Architecture</a> •
  <a href="#detailed-feature-guide">Guide</a> •
  <a href="#shortcuts">Shortcuts</a> •
  <a href="#getting-started">Getting Started</a>
</p>

<br />

<img src="docs/screenshots/hero-workspace-dark.png" alt="LogicLab DSD Dark Theme Workspace showing a Full Adder circuit and live colored K-Map" width="100%" />

<sub><em>Full Adder in Dark Theme — live signal propagation (green = HIGH, gray = LOW), glowing output LEDs, and synchronized Karnaugh Map with color-coded equation chips.</em></sub>

</div>

---

**LogicLab DSD** is a browser-based Digital System Design (DSD) CAD studio for building, simulating, minimizing, and exporting combinational logic circuits. **Schematic capture, Boolean algebra, Truth Tables, Karnaugh Maps, timing waveforms, and IEEE 1164 VHDL designs & testbenches** stay synchronized in a single resizable workspace — directly in your browser with zero installation or build step.

---

## Core Capabilities

| Module | What It Does |
| :--- | :--- |
| **Circuit Board** | Interactive CAD canvas with `A`–`D` switches, `CONST` (`VCC`/`GND`), LEDs, `7-SEG` display, `2–4` input gates, magnet snapping, and alignment guides |
| **Equation Parser** | Converts plain English (`AND`, `OR`, `XOR`, `NOT`) and symbolic math (`+`, `·`, `'`, `⊕`) directly into circuits or truth tables |
| **Truth Table** | Bidirectional `2^N` table with crisp `#` / Input→Output dividers, click-to-test rows, `0 → 1 → X` don't-care cycling, and 2× PNG export |
| **Karnaugh Maps** | 1–4 variable Gray-code K-Maps with SOP/POS toggling, don't-care (`X`) grouping, wrap-around open loops, and hover-to-highlight chips |
| **Logic Minimizer** | Exact Quine–McCluskey + `XOR`/`XNOR` factoring + shared sub-expression synthesis across **6 gate styles**, one-click **Copy** equations, and standard Boolean notation (`·`, `+`, `'`, `⊕`, `(A ⊕ B)'`) |
| **Waveform Viewer** | Defaults to **Ideal (no delay)**; Binary timing diagram (`10 ns/step`), higher-contrast dividers, color-coded footer (blue inputs, green outputs), `▶ Play`, and **`Delay 1ns`** hazard detection |
| **VHDL Export** | One-click download of IEEE 1164 `design.vhd` (**Dataflow**, **Behavioral**, **Structural**) plus self-checking `testbench.vhd` |
| **Save & PNG Export** | Automatic browser autosave, validated `.json` Save/Load, and distinct **`⬇ Export PNG`** buttons across all **5 views** (Board, Minimized, Truth Table, K-Map, Waveform) in 3 themes |

---

## Visual Tour

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/minimized-light.png" alt="LogicLab DSD Light Theme showing Minimized Circuit with vertical bus rails and matched Boolean equations" width="100%" />
      <br />
      <strong>Light Theme — Minimized Circuit &amp; Live Bus Rails</strong>
      <br />
      <sub>Click any <code>A–D</code> rail badge to simulate live, hover any gate to trace its upstream cone, and view equations matched to the active gate style.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/bcd-7seg-waveform.png" alt="LogicLab DSD Dark Theme showing BCD to 7-Segment Decoder displaying 5 alongside live Timing Waveform" width="100%" />
      <br />
      <strong>Dark Theme — BCD to 7-Segment &amp; Waveform</strong>
      <br />
      <sub>Built-in 4-input BCD decoder displaying <code>5</code> with multi-input gates (2-, 3-, and 4-in) and a live timing diagram pinned at <code>t = 50 ns</code>.</sub>
    </td>
  </tr>
</table>

---

## Print-Ready 2× PNG Exports

Every distinct violet **`⬇ Export PNG`** button (**Circuit Board**, **Minimized Circuit**, **Truth Table**, **K-Map**, and **Timing Waveform**) opens a **PNG Export Theme** picker so you can download lab-report-ready 2× figures tailored to where you'll use them. On the Circuit Board and Minimized Circuit views, the export pill sits separately at the top-right away from the zoom controls (`− Fit +`).

1. **As Is (Current Theme)** — matches your active Dark or Light workspace theme (`logiclab-<view>.png`).
2. **Print-Ready Colored** — crisp pure `#ffffff` paper background, dark ink, and vivid print-safe signal and K-Map colors (`logiclab-<view>-print-color.png`).
3. **Print-Ready Black & White** — pure `#ffffff` background and `#000000` ink designed so **zero information is lost on monochrome printers** (`logiclab-<view>-print-bw.png`).

<table>
  <tr>
    <th width="50%">Print-Ready Colored (<code>-print-color.png</code>)</th>
    <th width="50%">Print-Ready Black &amp; White (<code>-print-bw.png</code>)</th>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/screenshots/kmap-print-color.png" alt="Exported 4-variable K-Map in Print-Ready Colored mode" width="100%" />
      <br />
      <sub>Pure white paper background, colored equation term chips, matching overlap dots, and textbook open wrap-around loops.</sub>
    </td>
    <td align="center">
      <img src="docs/screenshots/kmap-print-bw.png" alt="Exported 4-variable K-Map in Print-Ready Black and White mode with distinct dash patterns and geometric markers" width="100%" />
      <br />
      <sub>6 distinct monochrome dash patterns, matching geometric shape markers (<code>● ○ ■ ▲ ◆ ×</code>) on both chips and cells, bold <code>1</code>, muted <code>0</code>, and shaded italic <code>X</code>.</sub>
    </td>
  </tr>
</table>

> **Other B&W Print Adaptations**
> * **Truth Table:** Pure white background with crisp `#000000` outer frame and Input→Output divider, bold `1`, muted gray `0`, and shaded italic `X` (`logiclab-truthtable-print-bw.png`).
> * **Circuit Board & Minimized Schematic:** HIGH (`1`) wires draw thicker in `#000000` vs thinner `#64748b` LOW (`0`) wires; `1` badges/LEDs invert to solid black with white text; `7-SEG` renders black lit segments on a white screen.
> * **Timing Waveform:** Crisp `#000000` square waves, light grayscale pulse shading, dashed `X` bands, and bold monochrome hazard indicators.

---

## How It Works

Every input representation feeds the same pure-JavaScript analysis engine, keeping every view, simulation, and export strictly consistent:

```mermaid
flowchart LR
    subgraph IN["Inputs (Bidirectional)"]
        B["Circuit Board\n(Gates, 7-SEG, CONST)"]
        E["Boolean Equation\n(Natural Words / Symbols)"]
        T["Truth Table\n(0 / 1 / X Don't-Care)"]
        K["K-Map Cells\n(Gray-Code Grid)"]
    end

    subgraph CORE["Core Analysis Engine"]
        EV["3-Valued Evaluator\n(DAG, Cycle-Safe)"]
        QM["Quine-McCluskey\n(Exact + Don't-Cares)"]
        OPT["Optimizer & CSE\n(XOR/XNOR + 6 Gate Styles)"]
    end

    subgraph OUT["Synchronized Outputs"]
        M["Minimized Schematic\n(Live Rails + Hover Trace)"]
        W["Timing Waveform\n(Ideal & 1ns Hazard Sim)"]
        V["IEEE 1164 VHDL\n(design.vhd + testbench.vhd)"]
        EX["Exports\n(2× PNG Themes + .json)"]
    end

    B --> EV
    E --> B
    E --> T
    T <--> K
    T --> QM
    EV --> QM
    QM --> OPT
    OPT --> M
    EV --> W
    OPT --> V
    QM --> K
    T --> EX
    M --> EX
    K --> EX
    W --> EX
    B --> EX
```

---

## Detailed Feature Guide

### 1. Interactive Circuit Board, Magnet Snapping & Gestures
* **Complete Gate & I/O Library:** Place `INPUT` switches (`A`–`D`), `OUTPUT` LEDs, `CONST` (`VCC`/`GND`) sources, a modular **`7-SEG`** display (`a`–`g` pins), and all 7 standard gates (`AND`, `OR`, `NOT`, `NAND`, `NOR`, `XOR`, `XNOR`).
* **Multi-Input Gates (`2–4` Inputs):** Toggle between `2-In`, `3-In`, and `4-In` in the palette bar to place new multi-input gates or resize selected gates live.
* **Magnet Pin Snapping & Alignment Guides:** While wiring, nearby compatible pins magnetically snap and glow green — click to connect cleanly. While dragging parts, dashed alignment guides snap to neighbor rows/columns and grid points. **Hold `Ctrl`** to temporarily disable both magnet and grid snapping for free placement.
* **Cycle Protection & Split Pane:** Feedback loops are blocked automatically. Drag the vertical divider between the board and analysis panel (or double-click it to reset) to customize your workspace layout.

### 2. Natural Boolean Equation Parser
Type equations using plain words or textbook symbols with a live parsed preview. Press **`Enter`** (**Draw Equation**) to build the gate network on the board, or **`Shift + Enter`** (**Fill Table**) to populate the Truth Table and K-Map directly. Displayed output always uses standard Boolean algebra notation (**`·`**, **`+`**, **`'`**, **`⊕`**, **`(A · B)'`**, **`(A + B)'`**, **`(A ⊕ B)'`**), while silently accepting math/logic symbols (**`⊙`**, **`∧`**, **`∨`**, **`¬`**, **`↑`**, **`↓`**) if pasted.

<details>
<summary><strong>View Equation Syntax &amp; Examples</strong></summary>

<br />

| Operation | Accepted Syntax | Example |
| :--- | :--- | :--- |
| **AND** | `AND`, `·`, `*`, juxtaposition | `A and B`, `A·B`, `AB` |
| **OR** | `OR`, `+` | `A or B`, `A + B` |
| **NOT** | `NOT`, `'`, `!`, `~` | `not A`, `A'`, `!A` |
| **NAND / NOR** | `NAND`, `NOR` | `A nand B`, `A nor B` |
| **XOR / XNOR** | `XOR`, `^`, `⊕`, `XNOR` | `A xor B`, `A ⊕ B`, `A xnor B` |
| **Assignment** | Optional `F =` prefix | `F = (A'B + AB')` |
| **Custom Labels** | Renamed board inputs | `Cin`, `Sum`, `Sel` |

</details>

### 3. Bidirectional Truth Table, Don't-Cares (`X`) & K-Maps
* High-contrast table styling separates the `#` index column, Input→Output boundary, and alternating rows so values are effortless to scan. Export directly via the **`⬇ Export PNG`** button in the Truth Table toolbar.
* Click any **Truth Table** row to drive those input values live onto the Circuit Board and `7-SEG` display.
* Click any output cell in either the **Truth Table** or **K-Map** to cycle **`0 → 1 → X` (don't-care)**. On 4-input `7-SEG` circuits, use the one-click **`Mark 10–15 as X (BCD)`** helper to mark unused BCD states automatically.
* **Textbook K-Maps:** Toggle between **SOP (`1`s)** and **POS (`0`s)** with exact Gray-code wrap-around open loops, overlap dots, and hover-to-highlight term chips.

### 4. Logic Minimization & 6 Gate Styles
Combines exact **Quine–McCluskey** minimization (with cyclic-core handling and don't-care expansion) with automatic **`XOR` / `XNOR` parity factoring** and **multi-output common sub-expression sharing (CSE)** — e.g., keeping a Full Adder at 5 gates.

The **Minimized Boolean Equations** panel updates automatically to match the selected minimization method using textbook Boolean notation (`(A ⊕ B)'` for XNOR, `(A · B)'` for NAND, `(A + B)'` for NOR). Each equation card includes a **`Copy`** button so students can paste, edit, and rebuild it directly in the Equation Bar.

| # | Gate Style | Description |
| :-: | :--- | :--- |
| **1** | **Minimized (Fewest Gates)** *(Default)* | Full gate library + `XOR`/`XNOR` factoring + shared sub-circuits |
| **2** | **Minimized (2-Input Only)** | Same factoring and sharing, restricted strictly to 2-input gates |
| **3** | **2-Input Gates (SOP / POS)** | Classic two-level SOP or POS expanded into 2-input gates |
| **4** | **2–4 Input Gates (SOP / POS)** | Textbook two-level SOP or POS using up to 4-input gates |
| **5** | **NAND Gates Only** | Universal NAND-only implementation (inverters via tied NANDs) |
| **6** | **NOR Gates Only** | Universal NOR-only implementation (inverters via tied NORs) |

### 5. Timing Waveform, Unit-Delay (`1ns`) & Hazard Detection
* Defaults to **Ideal (no delay)** on startup and whenever loading a preset.
* Plots Binary digital square waves across every input combination (`10 ns` per time slice) with crisp grid dividers and a stronger horizontal separator between **IN** and **OUT** tracks.
* The bottom status readout color-codes **inputs in blue** and **outputs in green** (amber for `X` don't-cares) to match their waveform tracks.
* Click any slice or press **`▶ Play`** to step through cycles and drive the Circuit Board live.
* Switch to **`Delay 1ns`** to simulate `1 ns/gate` unit propagation delay and automatically flag **static-1**, **static-0**, and **dynamic hazards (glitches)** with a live badge.

### 6. IEEE 1164 VHDL & Testbench Export
Download synthesis-ready **`design.vhd`** and an exhaustive self-checking **`testbench.vhd`** (`tb_logiclab_design`) with `assert` checks for every input combination (don't-care outputs emit `'-'` literals and skip assertions automatically).

| Architecture Style | Sub-Options |
| :--- | :--- |
| **Dataflow** | Boolean (`<=`), `when / else`, `with / select` |
| **Behavioral** | `if / else`, `case / when` |
| **Structural** | **Minimized** netlist or **Board Circuit** netlist |

### 7. Built-In Example Circuits

| Preset | Inputs → Outputs | Highlights |
| :--- | :--- | :--- |
| **Redundant 6-Gate Circuit** | `A, B, C → F` | Demonstrates gate reduction from 6 gates down to the minimal expression |
| **Half Adder** | `A, B → Sum, Cout` | Clean introductory `XOR` + `AND` arithmetic block |
| **Full Adder** | `A, B, C → Sum, Cout` | Multi-output parity factoring and shared `A ⊕ B` sub-circuit (5 gates) |
| **2-to-1 Multiplexer** | `A, B, C → Y` | Classic selector logic (`S'D0 + SD1`) |
| **BCD to 7-Segment Decoder** | `A–D → 7-SEG (a–g)` | Multi-input `2–4` gate sharing, live digit display, and `Mark 10–15 as X (BCD)` |

---

## Shortcuts

<details open>
<summary><strong>Keyboard, Mouse &amp; Trackpad Controls</strong></summary>

<br />

| Action | Shortcut |
| :--- | :--- |
| **Select all parts** | `Ctrl + A` |
| **Undo / Redo** | `Ctrl + Z` / `Ctrl + Y` (or `Ctrl + Shift + Z`) |
| **Copy / Paste / Duplicate** | `Ctrl + C` / `Ctrl + V` / `Ctrl + D` |
| **Disable magnet &amp; grid snap** | Hold `Ctrl` while dragging or wiring |
| **Multi-select / Box select** | `Shift + Click` or `Shift + Drag` |
| **Delete selected part or wire** | `Del` / `Backspace` or `Ctrl + Right Click` |
| **Pan &amp; Zoom** | Two-finger trackpad scroll / pinch, `Ctrl + Wheel`, or drag empty canvas |
| **Equation Bar** | `Enter` (Draw Equation) • `Shift + Enter` (Fill Table) |
| **Close active modal / cancel wire** | `Esc` |

</details>

---

## Current Scope & Limitations

| Boundary | Details |
| :--- | :--- |
| **Max 4 Inputs (`A`–`D`)** | Supports 1–4 inputs (up to 16 truth-table rows) so K-Maps stay readable and exact Quine–McCluskey runs instantaneously. |
| **Combinational Logic Only** | Sequential elements (flip-flops, latches, clocks, registers) and feedback wire loops are not supported. |
| **3-Valued Spec vs Binary Board** | Don't-cares (`X`) work across Truth Tables, K-Maps, Minimization, Waveforms, and VHDL (`'-'`). Physical board gates simulate strict `0`/`1`. |
| **Simplified Delay Model** | Offers **Ideal** (zero-delay) and **Unit-Delay (`1 ns/gate`)** simulation; physical capacitance and wire RC delays are not modeled. |

---

## Getting Started

Open **[LogicLab DSD Live Simulation](https://mohaimen00.github.io/LogicLab_DSD/)** directly in your browser — no installation required.

<details>
<summary><strong>For Developers: Run Locally &amp; Unit Tests</strong></summary>

<br />

* **Run Locally:** Serve the folder over HTTP (for example, `python3 -m http.server` or VS Code Live Server) and open `index.html`. *(Opening via `file://` is blocked by browser ES module rules.)*
* **Run Unit Tests:** Open `tests/runner.html` over your local server, or run `node tests/logic.test.mjs`.

</details>

---

## Project Structure

```text
LogicLab_DSD/
├── index.html                   # App shell, toolbars & modals (Guide, Rename, PNG Theme Picker)
├── styles.css                   # Light & Dark CAD themes
├── docs/
│   └── screenshots/             # README showcase screenshots & 2× PNG export samples
├── js/
│   ├── constants.js             # Node dimensions, colors, VHDL reserved words
│   ├── utils.js                 # 3-valued bit helpers, geometry & gate evaluation
│   ├── qm.js                    # Exact Quine–McCluskey solver (don't-cares + cyclic core)
│   ├── parser.js                # Natural-word & symbolic Boolean equation parser
│   ├── optimizer.js             # XOR/XNOR factoring, CSE & 6 gate synthesis styles
│   ├── vhdl.js                  # Dataflow, Behavioral & Structural IEEE 1164 VHDL generator
│   ├── svg-shapes.js            # Gate symbols, 7-SEG display & K-Map geometry
│   ├── state.js                 # App state, undo/redo, DAG evaluator & analysis engine
│   ├── renderers.js             # Board, Table, K-Map, Minimized, Waveform & VHDL renderers
│   ├── persistence.js           # Autosave, JSON Save/Load & 3-theme 2× PNG exporters
│   └── main.js                  # Entry point, presets, magnet snapping, gestures & bindings
└── tests/
    ├── logic.test.mjs           # Pure ES module unit test suite (browser & Node)
    └── runner.html              # Browser test runner
```

---

## Project & Academic Information

| Field | Details |
| :--- | :--- |
| **Live Simulation** | **[mohaimen00.github.io/LogicLab_DSD](https://mohaimen00.github.io/LogicLab_DSD/)** |
| **Source Code** | **[github.com/Mohaimen00/LogicLab_DSD](https://github.com/Mohaimen00/LogicLab_DSD)** |
| **University** | Al-Naji University |
| **Department** | Department of Cyber Security Engineering |
| **Prepared By** | Mohaimen Mohammed Fakhri (**[@Mohaimen00](https://github.com/Mohaimen00)**) |
