# GeoPick architecture

This document describes how GeoPick is put together: its components, how data flows
between them, and how it is configured and built. How a georeference is computed is
described in [methods.md](methods.md); why things are as they are, in
[decisions.md](decisions.md).

It describes **GeoPick 2.1.1 as implemented** (commit `1907982`). Line references
(`app.py:NN`, `map.js:NN`) are to files in `flask_api/` and `src/` at that commit.

## Contents

1. [Overview](#overview)
2. [Front end](#front-end)
3. [Back end](#back-end)
4. [Data flows](#data-flows)
5. [Configuration](#configuration)
6. [Build, tests and deployment](#build-tests-and-deployment)
7. [Known inconsistencies](#known-inconsistencies)

## Overview

GeoPick has two parts, built and run separately:

- a **front end**: a static web application (HTML, JavaScript, CSS) bundled with webpack
  into `dist/`. It runs entirely in the browser.
- a **back end**: a Flask API (`flask_api/`) that computes georeferences and stores
  shared ones in a PostgreSQL database.

```
                 ┌──────────────────────── browser ────────────────────────┐
                 │  GeoPick front end (Leaflet, jQuery)                    │
                 └───┬───────────────┬──────────────┬──────────────┬───────┘
                     │ JSON over     │              │              │
                     │ HTTP          │              │              │
              ┌──────▼──────┐  ┌─────▼──────┐ ┌─────▼──────┐ ┌─────▼──────┐
              │ GeoPick API │  │ Base maps  │ │ Nominatim  │ │ Matomo     │
              │ (Flask)     │  │ OSM, Esri  │ │ (place     │ │ (usage     │
              └──────┬──────┘  └────────────┘ │  search)   │ │  stats)    │
                     │ SQLAlchemy             └────────────┘ └────────────┘
              ┌──────▼──────┐
              │ PostgreSQL  │
              └─────────────┘
```

The API can also be used directly, without the front end, through
`POST /v1/georeference-dwc` (see [Data flows](#d-direct-api-use)). It is documented for
users on the API docs page (`src/api_docs.html`, generated from `src/swagger-config.yaml`).

## Front end

Leaflet (map and drawing, with `leaflet-draw`), jQuery (panels, requests), the
browser's native `<dialog>` element for messages, and a few helpers:
`wkt-parser-helper` (WKT ↔ GeoJSON), `@turf/turf` (building multi-geometries), `joi`
(URL parameter validation).
Dependencies are declared in `package.json` and locked in `package-lock.json` (install with `npm ci`).

| File | Role |
|---|---|
| `src/map.js` | Entry point of the main page. Creates the map, base layers and drawing controls; handles every way of entering a locality (drawing, Nominatim search, WKT, keyboard, URL parameters); the copy and share buttons. |
| `src/api.js` | All calls to the GeoPick API (`fetch`), and the parsing of their responses. |
| `src/info.js` | The info panel: shows the result, builds the Darwin Core record, copies it to the clipboard; the message wrappers (`dialogError`, `dialogConfirm`, …). |
| `src/dialog.js` | Modal messages and confirmations on the native `<dialog>` element (`openDialog`). |
| `src/urlparams.js` | Validates the URL parameters `?lat=&lon=&unc=` (show a point-radius) and `?locationid=` (open a shared georeference). |
| `src/cookies.js` | Shows the "what's new" dialog once per browser (cookie `GeoPick_v2.0.0_hasBeenVisited`). |
| `src/swagger.js`, `src/swagger-config.yaml` | The API docs page (Swagger UI). |
| `src/index.html` | Main page template. |
| `src/about.html`, `src/help.html`, `src/changelog.html`, `src/api_docs.html` | Static pages. |
| `src/index.css`, images | Styles and images. `src/mystyle.css` is empty but still built into `css/mystyles.css`, which the pages link. |

`map.js` keeps the geometries in four Leaflet layers:

- `site_layer`: the locality being georeferenced (drawn or imported);
- `nominatim_layer`: the geometry of a Nominatim search result, before it is imported;
- `mbc_layer`: the circle returned by the API, as a polygon;
- `centroid_layer`: the corrected center.

**External services used by the browser** (no GeoPick server in between):

- base maps: OpenStreetMap tiles (`map.js:270`) and Esri World Imagery (`map.js:277`);
- place search: Nominatim (`map.js:256`), which returns GeoJSON geometries. It is
  queried once when the user presses Enter, not while typing: the
  [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/)
  forbids search-as-you-type on the public API;
- usage statistics: Matomo, a tracking snippet in each HTML page.

## Back end

Flask 3, with Flask-SQLAlchemy and Flask-Migrate (Alembic) for persistence,
Flask-JWT-Extended for tokens, Flask-CORS, and GeoPandas, Shapely and pyproj for the
geometry. Dependencies are in `requirements.txt`.

| File | Role |
|---|---|
| `flask_api/app.py` | The Flask application: configuration, routes, request parsing, assembly of the Darwin Core response of `georeference-dwc`. |
| `flask_api/geopick.py` | The georeferencing algorithm: smallest enclosing circle, corrected center, geographic radial, spatial fit. See [methods.md](methods.md). |
| `flask_api/models.py` | The database tables (SQLAlchemy models). |
| `flask_api/dbutils.py` | Database reads and writes. |
| `flask_api/commands/custom_commands.py` | Flask CLI command `flask create_superuser`. |
| `flask_api/migrations/` | Alembic migrations (`flask db upgrade`). |
| `flask_api/tests/test_geopick.py` | pytest tests. |

### Endpoints

All endpoints are under `/v1/`. All except `/v1/authenticate` require a JWT bearer
token. How the web application obtains its token will be documented after a planned
review of authentication.

| Method | Path | What it does | Used by |
|---|---|---|---|
| `POST` | `/v1/sec` (`app.py:188`) | Takes a GeoJSON geometry; returns the circle (`mbc`), the corrected center (`centroid`), the input (`site`), the geographic radial in metres rounded to 1 m (`uncertainty`) and `spatial_fit`. Stores nothing. | Front end |
| `POST` | `/v1/georeference-dwc` (`app.py:199`) | Takes a WKT geometry plus optional `locality`, `georeferencedBy`, `georeferenceRemarks`; returns a Darwin Core record and stores it. | Direct API users |
| `POST` | `/v1/georeference` (`app.py:144`) | Stores a georeference record under a given `locationid`. | Front end (share) |
| `GET` | `/v1/georeferences/<locationid>` (`app.py:153`) | Returns a stored record. | Front end (share link) |
| `GET` | `/v1/georeferences` (`app.py:163`) | Lists stored records, paginated (`page`, `per-page`). Superuser only. | Administration |
| `POST` | `/v1/user` (`app.py:268`) | Creates a user. Superuser only. | Administration |
| `POST` | `/v1/authenticate` (`app.py:287`) | Returns a token for a username and password. | Direct API users |
| `GET` | `/v1/version` (`app.py:262`) | Returns the API version (`version-api` in `package.json`). | — |

### Database

Two tables (`models.py`):

- `user`: `id`, `username`, `password` (hashed). The superuser is created from `.env` by
  `flask create_superuser`.
- `shared_georeference`: `id`, `locationid` (unique), `georef_data` (the record, as JSON
  text) and `time_created`.

Only georeferences that are shared (front end) or computed through
`georeference-dwc` (API) are stored. Computing a georeference in the web application
through `/v1/sec` stores nothing.

## Data flows

### (a) Georeferencing in the web application

1. The user draws a polygon or line (`map.js:390`), imports a Nominatim result
   (`map.js:79`) or pastes WKT (`map.js:149`).
2. If the layer holds more than one feature, `api.js` combines them into a
   `MultiPolygon` or `MultiLineString` with turf (`api.js:85`, `api.js:231`).
3. The front end sends the GeoJSON to `POST /v1/sec` (`api.js:100`, `api.js:245`).
4. `app.py` reads it into a GeoSeries in EPSG:4326 and calls `geopick.py`, which returns
   the corrected center, radial, circle and spatial fit.
5. The front end draws the circle and corrected center and fills the info panel
   (`info.js:218`).

**Points and circles do not go to the API.** A circle drawn on the map
(`map.js:390`), a point and uncertainty typed in (`map.js:187`), a WKT `POINT`
(`map.js:149`) or the URL parameters `?lat=&lon=&unc=` are shown as a circle by Leaflet
and copied to the info panel as given.

### (b) Copying and sharing

1. The user fills in `locality` and `georeferencedBy` and validates (`map.js:708`).
2. On copy or share (`map.js:761`), if the georeference has no `locationID` yet, the
   front end:
   - creates one, `geopick-v<version>-<UTC time>-<random 0–999>` (`info.js:40`);
   - builds the share link, `<site origin>/<BASE_APP_URL>?locationid=<locationID>`
     (`info.js:52`);
   - builds the Darwin Core record (`info.js:109`), adds the circle as
     `sec_representation`, and stores it with `POST /v1/georeference` (`api.js:192`).
     It counts as stored only on a 2xx reply; otherwise the `locationID` and share link
     are cleared and an error is shown.
3. The record is copied to the clipboard as a tab-separated row, with or without a
   header row (`info.js:104`, `info.js:162`). All copies go through `copy_text`
   (`info.js:181`), which reports success only after the write has worked. If it fails
   (for instance, the browser offers no clipboard outside HTTPS), an error is shown and
   the stored `locationID` is kept.

### (c) Opening a share link

`?locationid=<id>` makes the front end call `GET /v1/georeferences/<id>`
(`api.js:130`) and redraw the stored footprint, circle and corrected center, and the
text fields. If no circle was stored (a point-radius entered directly), the circle is
rebuilt from the coordinates and `coordinateUncertaintyInMeters`.

### (d) Direct API use

A client obtains a token (`POST /v1/authenticate`) and sends a WKT geometry to
`POST /v1/georeference-dwc`. `app.py` checks that all coordinates are within longitude
[-180, 180] and latitude [-90, 90] (`app.py:96`), calls `geopick.py`, assembles the
Darwin Core record (`app.py:234`), stores it, and returns it. The `locationID` is
`geopick-api-<version-api>-<UTC time>-<random 100–999>` (`app.py:66`).

## Configuration

Configuration comes from a `.env` file in the repository root; `.env_example` is the
template. Values are read at two different times:

- **at build time**, by webpack (`dotenv-webpack`), which copies them into the
  JavaScript bundle: they are public once the front end is deployed;
- **at run time**, by Flask (`python-dotenv`) and the CLI command.

| Key | Read by | Purpose |
|---|---|---|
| `API_URL` | front end (build) | Base URL of the API (`api.js:8`, `swagger.js:5`). |
| `BASE_APP_URL` | front end (build) | Path of the application under its host, used in share links. Not in `.env_example`. |
| `BING_API_KEY` | front end (build) | Read (`map.js:29`) but no longer used: Bing layers were replaced by Esri. |
| `SQLALCHEMY_DATABASE_URI` | API | Database connection. |
| `SECRET` | API | Key that signs JWT tokens. |
| `USERNAME`, `PASSWORD` | API, CLI | Superuser created by `flask create_superuser`. |
| `API_REQUEST_ORIGINS` | API | Address of the web application; also the base of `shareLink` in `georeference-dwc`. |
| `API_PORT` | API | Port when `app.py` is run directly. |
| `ENV` | — | In `.env_example`; not read by the code. |
| `MAX_PTS_PER_POLYGON`, `TOLERANCE` | — | In `.env_example`; not read. The simplification settings are hard-coded in `geopick.py` (see [methods.md](methods.md)). |

## Build, tests and deployment

- **Front end:** built with Node.js 26 (`.nvmrc`; `engines` in `package.json`).
  `npm run build` (`webpack.prod.js`) writes `dist/`; `npm start` (`webpack.dev.js`)
  serves it at `http://localhost:8085` for development. Entry points and pages are listed
  in `webpack.common.js`.
- **API:** the `Dockerfile` builds the API only (Python 3.11). On start it runs
  `flask db upgrade` and `flask create_superuser`, then serves `app.py` with uWSGI on port
  8000 (4 processes, 2 threads). Its `test` stage builds a test database and runs
  pytest.
- **Tests:** three pytest tests in `flask_api/tests/test_geopick.py`: `.env` present,
  API version, authentication. There are no tests of the georeferencing results and no
  front-end tests.
- **CI:** `.github/workflows/CI.yml` runs the pytest tests; it is started by hand
  (`workflow_dispatch`), not on push or pull request.
- **Deployment:** GeoPick is hosted by GBIF at https://geopick.gbif.org. How it is
  deployed there is not documented yet.

Local installation is described in the README ("How to install").

## Known inconsistencies

Facts found in the code, recorded here so that they are not mistaken for intended
behaviour. None has been changed.

- **The Darwin Core record is assembled in two places**: in the browser
  (`info.js:109`) for the web application, and in `app.py:234` for `georeference-dwc`.
  The two differ:
  - `locationID` prefix: `geopick-v2.1.1-…` (browser) vs `geopick-api-1-…` (API);
  - `shareLink`: built from the browser's address and `BASE_APP_URL` vs from
    `API_REQUEST_ORIGINS`;
  - `footprintSpatialFit` for lines and points: `null` (browser) vs `""` (API);
  - `georeferencedDate`: taken from the user's computer clock vs from the server clock
    (both UTC, to the millisecond);
  - `coordinateUncertaintyInMeters`: rounded to 1 m by `/v1/sec` vs to 0.1 m by
    `georeference-dwc` (see [methods.md](methods.md)).
- **`GET /v1/georeferences/<locationid>` returns `path: '/?share=<id>'`**
  (`app.py:158`), but the front end opens shared georeferences with `?locationid=`.
  The front end does not use `path`.
- **`.env` keys**: `BING_API_KEY`, `ENV`, `MAX_PTS_PER_POLYGON` and `TOLERANCE` are
  unused; `BASE_APP_URL` is used but missing from `.env_example` (see
  [Configuration](#configuration)).
- **Unused code in `app.py`**: `iterate_coordinates` and `cleanGeoJSON` are not called;
  `sqlite3` and `time` are imported but not used.
