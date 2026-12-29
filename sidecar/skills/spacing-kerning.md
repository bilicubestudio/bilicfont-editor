# Spacing and kerning

Spacing gives text an even rhythm; kerning repairs the few pairs spacing cannot. Space first, kern last, and kern as little as possible.

## Control-glyph method

1. **Straight lowercase**: set `n` so `nnnn` looks evenly woven: each sidebearing is roughly a quarter to a third of the counter of `n`. Both sides of `n` are usually equal (the arch side slightly less).
2. **Round lowercase**: set `o` in `nnonn` until the `o` looks the same distance from its neighbours as the `n`s from each other. Rounds need smaller sidebearings than straights, about 50-65%.
3. **Capitals**: `H` (straight) in `HHHH`, then `O` in `HHOHH`. Capitals get more space than lowercase.
4. **Everything else by shape**: straight sides take the straight value, round sides the round value, diagonals and open sides (`v w x y`, the right of `r c`, `T` arms) very little, often 10-30 units.

In the designkit these values are the spec's `spacing.straight`, `spacing.round` and `spacing.diagonal` (fractions of the stem), applied per side by `shape` or by a recipe's `spacing`.

## Test strings

`HOHOH nonon`, `HHOHH nnonn`, `hamburgefonstiv`, `Handgloves`, then real words and a paragraph. Look at the paragraph from a distance (or small): dark clumps and holes show spacing errors better than big letters do. Use `render_proof` with `strings` and `paragraph`.

## Kerning

- Kern only pairs that look wrong after spacing. Typical: `T` `V` `W` `Y` `A` `L` `P` `F` with round or diagonal neighbours, and punctuation after them (`T.`, `V,`, `L'`).
- Use classes so similar glyphs share values (`o c e q d` on the right of `T`). `font_kerning` shows what exists; `kerning_set` sets a pair or a class pair.
- Priority pairs: `AV AW AY AT LT LV LW LY PA TA VA WA YA To Tr Ta Te Ty Vo Va Ve Wo Wa Yo Ya F. P. T. V. Y. ,T`.
- Typical values at 1000 units: -20 to -60 for mild pairs, -80 to -120 for `T o`, `V A` type pairs. Positive kerning is rare (`f)` `( j`).
- Too much kerning means the spacing is wrong; fix the sidebearings instead.
