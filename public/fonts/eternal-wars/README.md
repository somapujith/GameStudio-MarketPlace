# Eternal Wars fonts

Self-hosted (the hub's CSP allows no external fonts), subset to Latin (+ Devanagari for Eczar) and converted to woff2 with fontTools.

- `eczar-var.woff2`: **Eczar** (variable, weight 400-800) by Vaibhav Singh / Rosetta Type. Display face.
  Source: https://github.com/google/fonts/tree/main/ofl/eczar. Licence: SIL Open Font License 1.1, `OFL-Eczar.txt`.
- `mukta-{regular,medium,semibold,bold}.woff2`: **Mukta** by Girish Dalvi / Ek Type. Text face.
  Source: https://github.com/google/fonts/tree/main/ofl/mukta. Licence: SIL Open Font License 1.1, `OFL-Mukta.txt`.

Rebuild: `python -m fontTools.subset <ttf> --unicodes=<latin ranges>[,U+0900-097F,U+200C-200D,U+25CC] --layout-features='*' --flavor=woff2`.
