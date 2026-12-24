# Zerre

**Touch a dot on the screen. Go all the way down to the transistor that lit it.**

### [▶ Try it in your browser](https://zerre.feritfurkanayyildiz.workers.dev/)

![From a dot of the snake down to its transistors](docs/fall.webp)

Zerre is a small, colourful computer that lives in one HTML file. You can play on it, draw on it and write programs for
it. You can also stop it at any moment, point at any dot and ask where that dot came from.

The picture above is a recording of the page, not an animation somebody drew. The game is compiled from its own
language, runs on its own operating system, and becomes instructions for its own processor. That processor is a complete
circuit of 121,496 transistors, and every one of them has its place and its wires on the chip you fall into.

*Zerre* is Turkish for "the smallest speck". The page speaks English and Turkish; the little computer inside speaks
Turkish.

## Try it

Open **[zerre.feritfurkanayyildiz.workers.dev](https://zerre.feritfurkanayyildiz.workers.dev/)**. There is nothing to install and no account.

You can also keep it: open [`dist/zerre.html`](dist/zerre.html), press **Download raw file** at the top right, and open
the file in your browser. That one file of 1.4 MB is everything. It works offline, and the page forbids itself to contact
anyone.

Press **Show me** for a short tour, or start with one of the three big buttons.

## Why? The past of a dot

![The cards that explain a dot in the head of the snake](docs/why.png)

Time stops. You touch a dot, and Zerre walks back through everything the computer has done until it finds the reason:
*this dot is orange because the snake's head is here, because it turned right, because you pressed a key a moment ago.*

The cards are not written in advance. The whole past is recorded, and the chain is found in it, instruction by
instruction. When the chain ends at a key, Zerre plays the same past once more **without** that key and checks that the
dot really changes. You can touch any card to go back to that moment, and continue from there into a different future.

## How? Ten floors down

![The whole chip while it works](docs/chip.webp)

The same dot, now downwards. Every floor is computed for the exact moment you asked about:

| | Floor | What you find there |
|:-:|---|---|
| 9 | Screen | The dot, and the colour it had before |
| 8 | Program | The line of the program that painted it, and who called that line |
| 7 | Instruction | The 32 bits the line became |
| 6 | Processor | The parts of the processor at work, step by step |
| 5 | Gate | The slowest path through the circuit in that step |
| 4 | Chip | 15,749 cells and 0.7 metres of wire on 0.58 × 0.56 mm. Yellow wires carry 1, blue ones 0 |
| 3 | Cell | One gate of that path, in its own place |
| 2 | Transistor | Which of its transistors conduct |
| 1 | Voltage | The curve between 0 and 1, solved from the equations of the transistors |
| 0 | Sand | The end of the stairs |

![The transistors of one cell, on and off](docs/cell.png)

You can drag the chip, zoom into it and touch any wire to see which line of the processor's source it belongs to.

## Break. Cut one wire

![A healthy computer and one with a single damaged wire](docs/break.png)

One wire of the chip gets stuck. A copy of the running computer goes on with the damaged chip, next to the healthy one,
and both receive the same keys. What happens is not scripted: the circuit decides.

There are twelve cuts worth seeing, among them [Storm](https://zerre.feritfurkanayyildiz.workers.dev/#boz=11364.1) (the picture above),
[Scattered snake](https://zerre.feritfurkanayyildiz.workers.dev/#boz=5888.1) and [Lying clock](https://zerre.feritfurkanayyildiz.workers.dev/#boz=9615.0). You can
also cut at random or choose a wire on the chip. Of 240 random cuts, 105 left no trace in a second of play. Every cut has
a link of its own: `#boz=11364.1` in the address opens the page with that wire already cut.

## The computer itself

![Two of the eight programs](docs/desktop.png)

| Program | What it is |
|---|---|
| Yılan | Snake. It plays by itself until you press an arrow key |
| Dehliz | A walk through a maze in 3D, looking for six beads |
| Boya | Paint |
| Defter | A notebook |
| Dosyalar | The files on the disk |
| Ucbirim | A terminal |
| Saat | A clock and a stopwatch |
| Atölye | A workshop: write a program, press *Çalıştır*, and it opens in a window of its own |

All of them are written in **Söz**, a small language made for this computer. Lines that start with `//?` are the reason
why Zerre can explain itself. They say in words what the next lines do, and the numbers in them are filled in from the
recording:

```
if k == K_RIGHT && old != Dir.left {
  //? tr: Yılan sağa dönecek
  //? en: The snake will turn right
  g.next = Dir.right
}
```

## What is proven, what is tested, what is a story

A page like this could easily pretend. So every link between two floors carries one of three labels:

| Link | Label | How |
|---|---|---|
| Past → present | proven | Everything is recorded and played again, instruction by instruction |
| Program → instructions | tested | 100,000 random programs: compiled code and a simple interpreter agree |
| Instructions → processor | tested, and compared again at every descent | 12 million random instructions side by side; the operating system starts on the circuit |
| Processor source → cells | proven | All 765 outputs, with a SAT solver whose proof is read by a separate checker |
| Cells → drawing | proven | The circuit read back from 1.68 million rectangles is the same circuit; 0 rule violations |
| Transistors → voltages | tested | Compared with formulas and with the value the gate must have |
| Sand | story | A picture. Only the number of electrons is computed |

And this is what Zerre does **not** claim:

- The chip was never manufactured. The process rules are my own, close to a real 0.18 micrometre process.
- The official RISC-V test suite was not used. Both models of the processor were written by the same author, so a rule
  misunderstood once could be wrong in both.
- While you play, instructions are run directly, not on the circuit. The circuit is computed for the moments you look at,
  and all the time for the damaged computer in *Break*. That one falls behind in heavy work such as Dehliz.
- Disk, sound, keyboard, mouse and memory are models of their behaviour, not circuits.
- *Why?* follows the strongest links first and stops after a second and a half. The card says so when that happens.
- Files you save inside the computer are gone when you reload the page.
- It was tried in Chromium browsers and at the size of a phone, but not on a real phone, in Firefox or in Safari.

## Build it yourself

You need Node 22 or newer and nothing else. The project uses no packages.

```
node tools/build.mjs                # writes dist/zerre.html, the same bytes every time
node tools/serve.mjs                # shows the page at http://localhost:8011 and builds it again at every reload
node tools/test.mjs                 # all tests, under a minute on six cores ("deep" for the long random runs)
```

<details>
<summary>More tools</summary>

```
node tools/chip.mjs                 # makes the chip again, byte for byte: cells, places, wires, checks (80 seconds)
node tools/chip.mjs check           # checks the stored chip again
node tools/check-layers.mjs         # every folder uses only the folders it may use
node tools/measure.mjs speed        # also: use, history, moments, dots, compiler
node tools/faults.mjs 240 9         # cuts 240 random wires and lists what happens
node tools/why.mjs "@1 key down" 2 130 130               # the causes of one dot, as text
node tools/shot.mjs a.png 3 "@1 app 1;@2 press up"      # plays a scene and saves the screen
node tools/pictures.mjs             # takes the pictures of this file again (needs Chrome or Edge)
```

</details>

<details>
<summary>Where everything is</summary>

| Folder | What is inside |
|---|---|
| `src/machine` | The computer as plain JavaScript: RV32IM with interrupts and memory protection, twice (simple and fast) |
| `src/soz` | Söz, the language of all programs: reader, types, optimiser, register allocation, RISC-V code, and an interpreter as a twin |
| `src/avlu` | Avlu, the operating system and its programs, written in Söz |
| `src/record`, `src/why` | Recording, going back in time, and the search for causes |
| `src/tel` | Tel, the language of the circuit, with a simple and a fast simulator |
| `src/chip` | The processor in Tel, the board around it, and the finished chip |
| `src/synth` | Circuit → AND gates → cells, SAT solver, proof checker, equality proof |
| `src/cells`, `src/spice` | Drawing rules, 26 cells with their transistors, voltage simulator |
| `src/layout` | Placement, clock tree, wiring, timing, packing |
| `src/descent` | One moment, computed on every floor and compared |
| `src/fault` | Broken wires |
| `src/view`, `src/page` | WebGL drawing of the chip, and the page itself |

</details>

The numbers in this file were measured. [docs/OLCUMLER.md](docs/OLCUMLER.md) (Turkish) lists them with the commands that
measure them, including the goals that were missed. [docs/TEKNIK.md](docs/TEKNIK.md) (Turkish) explains how the parts
work.

## Licence

MIT, see [LICENSE](LICENSE).
