# Experiments behind the plan

Three throwaway measurements, run on 2026-12-24 with Node 26.12.1 on a Ryzen 5 5600G. They only answer
"is this order of magnitude possible?". None of this code goes into the project.

| File | Question | Result |
|---|---|---|
| `gates.mjs` | Whole chip, gate by gate, as generated Wasm (13,000 random cells, 2,000 flip-flops) | 79,000 to 93,000 cycles/s |
| `isa.mjs` | RV32 interpreter in plain JS, one simple loop, no protection checks | 231 to 237 million instructions/s |
| `isa.mjs` | The same loop hand-translated to Wasm (best case, not representative) | 4,000 to 14,600 million instructions/s |
| `isa.mjs` | Find changed pages in 8 MB / restore 8 MB | 3.5 ms / 0.33 ms |
| `route.mjs 0.6 4 8000` | Wire 8,000 cells, 60% full, 4 routing layers | clean in 28 s |
| `route.mjs 0.6 5 8000` | Same, 5 routing layers | clean in 41 s |
| `route.mjs 0.7 5 8000` | 70% full, 5 routing layers | clean in 29 s |
| `route.mjs 0.6 5 15000` | 15,000 cells, 60% full, 5 routing layers | clean in 193 s |

The four routing runs were made side by side, so each would be somewhat faster alone.

A first routing run with much longer wires (average half-perimeter 273 tracks instead of about 100) failed: 65,734
shorts were left after two rounds and more than eight minutes. The netlists are random with an assumed locality, not a
real processor, so the result depends on the placer keeping connected cells close.
