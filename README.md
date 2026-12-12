# LogicLab DSD
### Interactive Digital System Design Studio, K-Map Visualizer & Circuit Simplifier

[![Launch Simulation](https://img.shields.io/badge/Live_Simulation-Launch_LogicLab_DSD-2563eb?style=for-the-badge)](https://mohaimen00.github.io/LogicLab_DSD/)
[![Institution](https://img.shields.io/badge/Al--Naji_University-Cyber_Security_Engineering-0f172a?style=for-the-badge)](https://github.com/Mohaimen00/LogicLab_DSD)
[![VHDL Standard](https://img.shields.io/badge/VHDL_Export-IEEE_STD__LOGIC__1164-059669?style=for-the-badge)](#6-ieee-1164-vhdl--testbench-export)

> **Try it online:** **[Launch LogicLab DSD Live Simulation](https://mohaimen00.github.io/LogicLab_DSD/)** — runs directly in your browser with zero setup or installation.

**LogicLab DSD** is a browser-based Digital System Design (DSD) CAD studio for building, simulating, minimizing, and exporting combinational logic circuits. Schematic capture, Boolean algebra, Truth Tables, Karnaugh Maps, waveforms, and VHDL testbenches stay synchronized in one workspace.

---

## Project & Academic Information

| Field | Details |
| :--- | :--- |
| **Live Simulation** | **[Launch LogicLab DSD Live Simulation](https://mohaimen00.github.io/LogicLab_DSD/)** |
| **Source Code** | **[LogicLab DSD GitHub Repository](https://github.com/Mohaimen00/LogicLab_DSD)** |
| **University** | Al-Naji University |
| **Department** | Department of Cyber Security Engineering |
| **Prepared By** | Mohaimen Mohammed Fakhri (**[@Mohaimen00](https://github.com/Mohaimen00)**) |
| **Supervised By** | Ali Al Bayati |

---

## Core Features

| Module | Summary |
| :--- | :--- |
| **Circuit Board** | Interactive CAD canvas with toggle switches (`A`–`D`), LEDs, `7-SEG` display, and `2–4` input logic gates |
| **Equation Parser** | Converts plain words (`AND`, `OR`, `XOR`, `NOT`) and symbols (`+`, `·`, `'`, `⊕`) into circuits or truth tables |
| **Truth Table** | Bidirectional $2^N$ table—click rows to test inputs on the board or click output bits to edit logic |
| **Karnaugh Maps** | Interactive 1–4 variable Gray-code K-Maps with textbook wrap-around loops and overlap dots |
| **Minimizer** | Exact Quine–McCluskey **SOP** & **POS** simplification with textbook bus-rail schematics and 4 gate styles |
| **Waveform Viewer** | Digital square-wave timing diagram (`10 ns/step`) with time-slice probing and live playback |
| **VHDL Export** | One-click download of IEEE 1164 `design.vhd` and self-checking `testbench.vhd` |

### 1. Interactive Combinational Circuit Board
* **Complete Gate & I/O Library:** Place toggle `INPUT` switches (`A`–`D`), `OUTPUT` LEDs, a modular **`7-SEG`** display (`a`–`g` pins), and standard gates (`AND`, `OR`, `NOT`, `NAND`, `NOR`, `XOR`, `XNOR`).
* **Multi-Input Gates (`2–4` Inputs):** Switch between `2-In`, `3-In`, and `4-In` in the palette bar to place multi-input gates or resize selected gates live.
* **Smart Wiring & CAD Controls:** Orthogonal auto-routing with solder junction dots, feedback loop protection, `Fit` zoom, `Undo`/`Redo` (`Ctrl+Z` / `Ctrl+Y`), multi-select (`Ctrl + Left Click` or `Ctrl/Shift + Drag`), quick delete (`Ctrl + Right Click` or `Del`), and **Dark** / **Light** themes.

### 2. Natural Boolean Equation Parser
* Supports both readable keywords (`AND`, `OR`, `NOT`, `NAND`, `NOR`, `XOR`, `XNOR` in any case) and symbolic Boolean notation (`+`, `·`, `*`, `'`, `!`, `~`, `^`, `⊕`) with a live formatted preview.
* **Draw Equation** constructs the exact gate network on the board; **Fill Table** evaluates the expression directly into the Truth Table and K-Map.

### 3. Bidirectional Truth Table & Interactive K-Maps
* Click any row in the **Truth Table** to apply those inputs to the Circuit Board and `7-SEG` display, or click any output cell to toggle `0 ↔ 1`.
* **Textbook K-Maps:** Supports **SOP (1s)** and **POS (0s)** grouping with distinct colored loops, open wrap-around edges, overlap dots, and hover-to-highlight term chips.

### 4. Quine–McCluskey Simplification & 4 Gate Styles
* Computes minimal **SOP** and **POS** equations, compares original board gate count against minimized gate count, and renders a textbook vertical bus-rail schematic (`A`, `A'`, `B`, `B'`, …).
* Synthesize minimized circuits onto the board in **SOP** or **POS** form using:
  1. **2-Input Gates (Default)**
  2. **Standard (2–4 Input Gates)**
  3. **NAND Gates Only**
  4. **NOR Gates Only**

### 5. Waveform Timing Diagram & Live Playback
* Plots digital square waves for all inputs and outputs across every input combination (`10 ns` per step).
* Click any time slice or press **`▶ Play`** to step through cycles and drive the Circuit Board live.

### 6. IEEE 1164 VHDL & Testbench Export
* Generates clean dataflow **`design.vhd`** and an exhaustive self-checking **`testbench.vhd`** with `assert` verification for every input vector.

### 7. Built-In Examples
Load 5 ready-made circuits from the top dropdown: **Redundant 6-Gate Circuit**, **Half Adder**, **Full Adder**, **2-to-1 Multiplexer**, and **BCD to 7-Segment Decoder**.

---

## Current Limitations

To keep simulation instant and aligned with introductory Digital System Design coursework, LogicLab DSD currently has the following boundaries:

| Limitation | Details |
| :--- | :--- |
| **Maximum of 4 Inputs (`A`–`D`)** | Circuits and tables support 1 to 4 input variables (up to 16 rows) so K-Maps remain readable on screen and exact minimization runs instantaneously. |
| **Combinational Logic Only** | Sequential components (flip-flops, latches, clocks, counters, registers) and feedback wire loops are not supported. |
| **Strict Binary Values (`0` and `1`)** | Don't-care (`X`) conditions and high-impedance (`Z`) states are not supported; every output cell evaluates strictly to `0` or `1`. |
| **Ideal Zero-Delay Simulation** | The Waveform viewer models functional state transitions (`10 ns` per input step) without physical gate propagation delays or glitch/hazard timing. |
| **One-Way VHDL Generation** | `design.vhd` and `testbench.vhd` are exported from your circuit or table, but editing VHDL text does not reverse-generate a schematic. |
| **Per-Output K-Map View** | Multi-output designs (such as the BCD to 7-Segment decoder) simplify each output independently and display one output's K-Map at a time. |

---

## Getting Started

* **Run Online:** Click **[Launch LogicLab DSD Live Simulation](https://mohaimen00.github.io/LogicLab_DSD/)** to start immediately in your browser.
* **Run Locally:** Clone **[LogicLab DSD on GitHub](https://github.com/Mohaimen00/LogicLab_DSD)** and open `index.html` (or `logiclab_dsd.html`) in any modern browser—no build tools or dependencies required.