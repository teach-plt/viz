# LR parser visualization

[shift-red](shift-red.html): The shift-red browser game for simulating a shift-reduce parser.

[shift-red2](shift-red2.html): A compact variant with the LBNF editor directly
beside the parsing history. Edit parser input in the first Stack · Input row.

In both shift-red apps, SPACE chooses the first available reduction, or shifts
when no reduction is available. In `shift-red`, all three column separators
are continuous and draggable; focused separators also support the arrow keys.

Both apps use `shift-red-actions.js` to interpret action strings. Shorter labels
are tried first, with backtracking to longer matches if a reduction or any
later action fails. If no complete reading works, the longest executable prefix
is shown followed by ERROR. Run the shared parser and app regression tests with
`node --test tests/shift-red-actions.test.cjs tests/shift-red2.test.cjs`.

[table-parse](table-parse.html): Run shift-reduce parsing with a computed LR parse table.

[lr-gen](lr-gen.html): Build an LR automaton and its parse table interactively.

Both tools offer LR(0), canonical LR(1), and LALR(1). The pressed button selects
which construction to use. URLs accept `flavor=lr0` (the default), `flavor=lr1`,
or `flavor=lalr1`; SAVE includes this choice. `lr-gen` displays lookahead sets on LR(1) items and reductions.
`table-parse` places reductions in their applicable token columns, with the EOF
column (`$`) last among tokens; cells containing multiple actions mark conflicts.
Table columns fill the available width and scale proportionally with the window.
Their proportions stay fixed when switching flavors. Drag a separator between
headings to resize neighboring columns, or focus it and use the Left/Right arrow keys.
Drag the line below the table heading to change the height of all table rows.
The line below the upper headings similarly resizes grammar and parsing-history
lines. Click anywhere in Stack · Input, including blank space, to use the parser
keyboard controls.
Shift actions come first and are the default in conflicts. Down Arrow replays
undone steps, then executes the next action at the end of the parsing history. LALR(1) combines the
lookaheads of canonical LR(1) states with matching LR(0) kernels.

Both LR apps order the class buttons LR(0) → LALR(1) → LR(1), after the motto.
Black labels indicate conflict-free classes; red labels indicate conflicts. Hover
for the smallest supported class. In `table-parse`, negative tooltips also list
conflicting states; `lr-gen` leaves the reason for the learner to discover.
Classification uses the complete grammar, independently of construction progress.

Both tables place reductions in token columns, with shift destinations first and
`$` last among tokens. Conflict cells and state cells have a red tint. Column
widths persist across flavor switches and resize proportionally with the window;
drag column separators to adjust them. Drag below the table headings to adjust
all row heights. In `lr-gen`, undone entries stay gray, and the augmented rule
retains its explicit `$` shift followed by `accept`.

`lr-gen` uses [Cytoscape.js](https://js.cytoscape.org/) and ELK for its offline
automaton display. Their licenses are included in `vendor/`; this project uses
the BSD 3-clause license.

Changing flavor restarts `lr-gen`. In `table-parse`, parsing restarts only when
the action table changes. `table-parse` keeps its unaugmented entrypoint and
uses EOF only as lookahead, without adding a shiftable EOF token.

`shift-red`, `shift-red2`, and `table-parse` have a Zen mode: use the floating expand/collapse
icon or **Alt+Z** to toggle it; **Escape** exits. Outside Zen mode, the icon sits
in the main area’s lower-right corner. In Zen mode, drag it to move it out of the way. Zen mode hides the main column headings and surrounding controls. The shift-red apps retain the action input without its caption or counter. In `table-parse`, the parse-table headings remain visible; only the upper row-height handle is hidden. Column resizing remains available in `shift-red2` and `table-parse`.
The parse position and sizing choices survive switching modes. URLs accept
`zen=1` to open in Zen mode.

## Grammar format: LBNF

The grammar is expected in Labelled Backus Naur Form [LBNF]() as understood by the BNFC tool,
although not all BNFC pragmas are recognized.
It supports labelled LBNF productions, empty productions, comments, list categories, and the built-in
`Ident`, `Integer`, `Double`, `String`, and `Char` terminals. LBNF macros and
custom token declarations must be expanded into labelled productions first.

The first production determines the start category (or use an `entrypoints` declaration).

## Example LR(0) grammar 0

```
R. E ::= E "-" Integer;
E. E ::= Integer;
```
Input:
```
3 - 2 - 1
```

- [shift-red2](https://teach-plt.github.io/viz/shift-red2.html?grammar=R.+E+%3A%3A%3D+E+%22-%22+Integer%3B%0AE.+E+%3A%3A%3D+Integer%3B&input=3+-+2+-+1&played=&user-input=)
- [table-parse](https://teach-plt.github.io/viz/table-parse.html?grammar=R.+E+%3A%3A%3D+E+%22-%22+Integer%3B%0AE.+E+%3A%3A%3D+Integer%3B&input=3+-+2+-+1&played=%5B%5D&user-input=%5B%5D&focus=0)
- [lr-gen](https://teach-plt.github.io/viz/lr-gen.html?grammar=R.+E+%3A%3A%3D+E+%22-%22+Integer%3B%0AE.+E+%3A%3A%3D+Integer%3B&steps=%5B%5D&tooltips=on)

## Example LR(0) grammar 1

```
S. E ::= E "-" T;
E. E ::= T;
T. T ::= Integer;
```
Input:
```
3 - 2 - 1
```

- [lr-gen](https://teach-plt.github.io/viz/lr-gen.html?grammar=S.+E+%3A%3A%3D+E+%22-%22+T%3B%0AE.+E+%3A%3A%3D+T%3B%0AT.+T+%3A%3A%3D+Integer%3B&steps=%5B%5D&tooltips=on)

## Example LR(0) grammar 2

```
S. E ::= E "-" T;
E. E ::= T;
T. T ::= Integer;
P. T ::= "(" E ")";
```
Input:
```
3 - 2 - 1
```

- [shift-red2](https://teach-plt.github.io/viz/shift-red2.html?grammar=S.+E+%3A%3A%3D+E+%22-%22+T%3B%0AE.+E+%3A%3A%3D+T%3B%0AT.+T+%3A%3A%3D+Integer%3B%0AP.+T+%3A%3A%3D+%22%28%22+E+%22%29%22%3B&input=3+-+2+-+1&played=&user-input=)
- [table-parse](https://teach-plt.github.io/viz/table-parse.html?grammar=S.+E+%3A%3A%3D+E+%22-%22+T%3B%0AE.+E+%3A%3A%3D+T%3B%0AT.+T+%3A%3A%3D+Integer%3B%0AP.+T+%3A%3A%3D+%22%28%22+E+%22%29%22%3B&input=3+-+2+-+1&played=%5B%5D&user-input=%5B%5D&focus=0)
- [lr-gen](https://teach-plt.github.io/viz/lr-gen.html?grammar=S.+E+%3A%3A%3D+E+%22-%22+T%3B%0AE.+E+%3A%3A%3D+T%3B%0AT.+T+%3A%3A%3D+Integer%3B%0AP.+T+%3A%3A%3D+%22%28%22+E+%22%29%22%3B&steps=%5B%5D&tooltips=on)

## Example LR(1) grammar

This grammar, adapted from the Implementing Programming Languages book, Section 3.7, p.51,
is LR(1) but not LR(0).
```
A. E ::= E "+" T;
E. E ::= T;
M. T ::= T "*" Integer;
T. T ::= Integer;
```
Input:
```
1 + 2 * 3
```

- [shift-red2](https://teach-plt.github.io/viz/shift-red2.html?grammar=A.+E+%3A%3A%3D+E+%22%2B%22+T%3B%0AE.+E+%3A%3A%3D+T%3B%0AM.+T+%3A%3A%3D+T+%22*%22+Integer%3B%0AT.+T+%3A%3A%3D+Integer%3B&input=1+%2B+2+*+3&played=&user-input=)
- [table-parse](https://teach-plt.github.io/viz/table-parse.html?flavor=lr1&grammar=A.+E+%3A%3A%3D+E+%22%2B%22+T%3B%0AE.+E+%3A%3A%3D+T%3B%0AM.+T+%3A%3A%3D+T+%22*%22+Integer%3B%0AT.+T+%3A%3A%3D+Integer%3B%0A&input=1+%2B+2+*+3&played=%5B%5D&user-input=%5B%5D&focus=0)
- [lr-gen](https://teach-plt.github.io/viz/lr-gen.html?flavor=lr1&grammar=A.+E+%3A%3A%3D+E+%22%2B%22+T%3B%0AE.+E+%3A%3A%3D+T%3B%0AM.+T+%3A%3A%3D+T+%22*%22+Integer%3B%0AT.+T+%3A%3A%3D+Integer%3B&steps=%5B%5D&tooltips=on)

## Example ambiguous grammar

```
S. E ::= E "-" E;
E. E ::= Integer;
```
Input:
```
3 - 2 - 1
```

- [shift-red2](https://teach-plt.github.io/viz/shift-red2.html?grammar=S.+E+%3A%3A%3D+E+%22-%22+E%3B%0AE.+E+%3A%3A%3D+Integer%3B&input=3+-+2+-+1&played=&user-input=)
- [table-parse](https://teach-plt.github.io/viz/table-parse.html?grammar=S.+E+%3A%3A%3D+E+%22-%22+E%3B%0AE.+E+%3A%3A%3D+Integer%3B&input=3+-+2+-+1&played=%5B%5D&user-input=%5B%5D&focus=0)
- [lr-gen](https://teach-plt.github.io/viz/lr-gen.html?grammar=S.+E+%3A%3A%3D+E+%22-%22+E%3B%0AE.+E+%3A%3A%3D+Integer%3B&steps=%5B%5D&tooltips=on)

## Dangling else

```
SIf. S ::= "if" "(" E ")" S;
SIfElse. S ::= "if" "(" E ")" S "else" S;
SExp. S ::= E ";";
EInt. E ::= Integer;
```
Input:
```
if (0) if (1) 2; else 3;
```

- [shift-red2](file:///Users/abel/Teaching/PLT/viz/shift-red2.html?grammar=SIf.+S+%3A%3A%3D+%22if%22+%22%28%22+E+%22%29%22+S%3B%0ASIfElse.+S+%3A%3A%3D+%22if%22+%22%28%22+E+%22%29%22+S+%22else%22+S%3B%0ASExp.+S+%3A%3A%3D+E+%22%3B%22%3B%0AEInt.+E+%3A%3A%3D+Integer%3B&input=if+%280%29+if+%281%29+2%3B+else+3%3B&played=.&user-input=&zen=0)
