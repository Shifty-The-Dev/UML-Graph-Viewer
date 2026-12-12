# Graph Viewer

An AI-generated web app that displays an interactive map of a PlantUML class diagram. Pan and zoom the overview, search for types, and open a type to see its fields, methods, and relationships.

## Prerequisites

- [Node.js](https://nodejs.org/) 20 or newer
- Python 3.9 or newer (standard library only)

## Run locally

The viewer loads `web/public/graph.json`. That file is generated from `include.puml` and is not checked in, so build it first.

From the **repo root**:

```bash
python -m importer include.puml -o web/public/graph.json
```

Then install dependencies and start the web app:

```bash
cd web
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

If the graph is missing, the page will tell you. Run the importer command again, then refresh.

## Other commands

Run these from the `web` folder:

| Command | What it does |
| --- | --- |
| `npm run graph` | Regenerates `public/graph.json` from `include.puml` |
| `npm run build` | Type-checks and builds a production bundle into `web/dist` |
| `npm run preview` | Serves the production build locally |

`npm run graph` expects Python to find the `importer` package at the repo root. If that fails, use the `python -m importer ...` command from the repo root instead.
