# Coding standards

The home repo's **coding standards**: fuzzy rules the **review** run enforces, for what no check can express. Grown and pruned via `/retro`.

## Factory map

- **A PR that changes a lifecycle step updates the factory map.** A lifecycle step is a label, a verdict, a state or a gate a ticket or PR passes through. When the PR adds, removes, renames or changes one, it updates the factory map (`site/map/`) in the same PR: the node it moves to, the labels that move it, its panel, or the table of labels that move no state.
