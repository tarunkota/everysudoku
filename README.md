# EverySudoku

EverySudoku is a static, browser-only explorer and solver for deterministic transformations of Gordon Royle's 49,158 minimal 17-clue Sudoku representatives.

## Local development

```bash
npm install
npm run generate:data
npm run dev
```

The generated `public/data/puzzles-v1.bin` asset contains all representatives and their precomputed solutions. Puzzle generation and exact index arithmetic run in a Web Worker with `BigInt`; there is no backend.

## Build and test

```bash
npm test
npm run build
```

The production build is written to `dist/` and is ready for static hosting, including GitHub Pages.

Before publishing, replace the `SOCIAL_LINKS` placeholders in `src/App.tsx` with the project owner's LinkedIn and GitHub URLs.

## Data credit

Representative puzzles come from Gordon Royle's collection as distributed in Denis Berthier's [`Sudoku-classif/Royle-49158-17c`](https://github.com/denis-berthier/Sudoku-classif/tree/main/Royle-49158-17c) repository.
