````markdown

# LogicLab DSD — Interactive Digital System Design Studio



**LogicLab DSD** is a zero-setup, browser-based Digital System Design (DSD) CAD studio for designing, simulating, minimizing, and exporting combinational logic circuits. Built as a single self-contained HTML application with zero external runtime dependencies, it connects every step of digital logic coursework in one synchronized workspace.



* **Live Web App:** https://mohaimen00.github.io/LogicLab_DSD/

* **Repository:** https://github.com/Mohaimen00/LogicLab_DSD.git



---



## Academic Information



* **Institution:** Al-Naji University — Department of Cyber Security Engineering

* **Prepared By:** Mohaimen Mohammed Fakhri ([Mohaimen00](https://github.com/Mohaimen00))

* **Supervised By:** Ali Al Bayati



---



## Key Features



### 1. Interactive Combinational Circuit Board

* **Logic Components:** Place toggle `INPUT` switches (`A`–`D`), `OUTPUT` LEDs, a modular **`7-SEG`** display block (labeled pins `a`–`g`), and standard gates (`AND`, `OR`, `NOT`, `NAND`, `NOR`, `XOR`, `XNOR`).

* **Multi-Input Gates (`2–4` Inputs):** Switch between `2-In`, `3-In`, and `4-In` in the palette bar to place real-world multi-input gates or resize selected gates live.

* **Clean Orthogonal Routing:** Automatically routes wires with solder junction dots for fan-out branches and blocks feedback loops to enforce combinational logic rules.

* **CAD Controls & Themes:** Pan and zoom canvas with one-click `Fit`, `Undo`/`Redo` (`Ctrl+Z` / `Ctrl+Y`), multi-select (`Ctrl + Left Click` or `Ctrl/Shift + Drag`), quick delete (`Ctrl + Right Click` or `Del`), and balanced **Dark** and **Light** themes.



### 2. Natural Boolean Equation Parser

* Supports both symbolic operators (`+`, `·`, `*`, `'`, `!`, `~`, `^`, `⊕`) and plain English keywords (`AND`, `OR`, `NOT`, `NAND`, `NOR`, `XOR`, `XNOR`) in upper or lower case, as well as implicit products (e.g., `((a and b) xor c)` or `A'B + BC`).

* Displays a live symbolic preview (`→`) with syntax validation.

* **Draw Equation:** Places the exact gate network for your typed expression directly onto the Circuit Board.

* **Fill Table:** Evaluates the expression across all input rows directly into the Truth Table and K-Map.



### 3. Live Bidirectional Truth Table

* Automatically evaluates all $2^N$ input combinations ($1 \le N \le 4$) in real time as you wire or toggle switches.

* Click any row to apply those input values to the Circuit Board and `7-SEG` display, or click any output bit (`0 ↔ 1`) to edit the truth table directly and synthesize a circuit.



### 4. Interactive Karnaugh Maps (K-Maps)

* Generates Gray-code K-Maps for 1 to 4 variables across every output signal in both **SOP (1s)** and **POS (0s)** modes.

* Draws textbook-style wrap-around loop borders with per-cell color dots so overlapping groups remain easy to distinguish.

* Hover over any minimized term chip to highlight its exact loop on the grid, or click any cell to flip `0 ↔ 1`.



### 5. Exact Quine–McCluskey Simplification & Schematic Builder

* Computes exact minimal **SOP** and **POS** equations and compares board gate count against minimized gate count.

* **Textbook-Style Minimized Schematic:** Renders vertical input and inverted-input bus rails (`A`, `A'`, `B`, `B'`, …) with solder-dot taps.

* **4 Gate Implementation Styles:** Preview and build circuits onto the board in **SOP** or **POS** form using:

  1. **2-Input Gates (Default)**

  2. **Standard (2–4 Input Gates)**

  3. **NAND Gates Only**

  4. **NOR Gates Only**



### 6. Waveform Timing Diagram

* Visualizes clean digital square waves for all inputs and outputs across every input combination (`10 ns` per step).

* Click any time slice or press **`▶ Play`** to step through cycles and drive the Circuit Board switches, LEDs, and `7-SEG` display live.



### 7. Automatic VHDL & Testbench Export

* Generates IEEE `STD_LOGIC_1164` dataflow **`design.vhd`** and an exhaustive self-checking **`testbench.vhd`** with `assert` verification for every input vector, ready to copy or download in one click.



### 8. Built-In Circuit Examples

Includes 5 ready-to-load presets from the top menu:

* **Redundant 6-Gate Circuit** (demonstrates hardware gate reduction)

* **Half Adder**

* **Full Adder**

* **2-to-1 Multiplexer**

* **BCD to 7-Segment Decoder**



---



## Project Structure & Usage



```text

LogicLab_DSD/

├── index.html          # Main web application entry point (logiclab_dsd.html)

└── README.md           # Project documentation

```



### Running Locally

No build tools, servers, or packages are required:

1. Clone the repository:

   ```bash

   git clone https://github.com/Mohaimen00/LogicLab_DSD.git

   ```

2. Open `index.html` (or `logiclab_dsd.html`) in any modern web browser.



---



## Scope & Design Boundaries



* **1 to 4 Inputs (`A`–`D`):** Keeps K-Maps readable on screen and ensures instant exact minimization across all 16 truth table rows.

* **Combinational Logic Only:** Cycles/feedback loops are automatically prevented so every circuit maps cleanly to a deterministic truth table.

* **Strict Binary (`0` and `1`):** Focuses on standard two-state logic gates without don't-care (`X`) ambiguity between the drawn circuit and truth table.

* **Per-Output Minimization:** Simplifies each output independently to match standard textbook K-Map methodology.

````
