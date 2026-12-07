# Decisions

Numbered record of decisions about GeoPick's method and outputs: what was decided, why,
and what follows from it. How the method works is described in
[methods.md](methods.md); this file records why it works that way.

## How to use this file

- Add an entry for every change that alters coordinates, uncertainty, spatial fit,
  footprints, the Darwin Core output or `georeferenceProtocol`, and for any other choice
  a future maintainer would otherwise have to guess.
- Entries are numbered in the order they are written (D1, D2, …) and never renumbered or
  deleted. A decision that is replaced keeps its entry, with status *Superseded by Dn*.
- Cite the relevant section of the Georeferencing Best Practices (GBP) or the
  Georeferencing Quick Reference Guide (QRG) when the decision concerns the method. Full
  references are in [methods.md](methods.md).
- Say what is known and what is assumed. If the reason for a past choice was not
  recorded, write "not recorded" rather than reconstructing one.

Template:

```markdown
## Dn. Title

- **Date:** YYYY-MM-DD
- **Status:** Accepted | Superseded by Dm | Proposed
- **Context:** the problem or question.
- **Decision:** what was decided.
- **Rationale:** why; GBP/QRG sections where relevant.
- **Consequences:** effect on outputs, limitations, follow-up.
- **References:** commits, issues, pull requests.
```

## Entries recorded retrospectively

Entries D1–D10 were written on 2026-12-06 for choices already present in GeoPick 2.1.1.
Their dates are those of the commits that introduced the choice. Where the reason was not
recorded at the time, this is stated. Commit hashes refer to this repository.

## D1. Point-radius georeference following GBP and the QRG

- **Date:** 2023-01-05 (first API version, `5fdfcb2`)
- **Status:** Accepted
- **Context:** GeoPick georeferences localities digitised as lines or polygons.
- **Decision:** Return a point-radius georeference: a corrected center and a geographic
  radial that encloses the whole locality, plus the original geometry as footprint.
- **Rationale:** the point-radius method is the method recommended by GBP (§3.3.2) and
  the one the QRG describes step by step; its output maps directly onto Darwin Core
  (`decimalLatitude`, `decimalLongitude`, `coordinateUncertaintyInMeters`).
- **Consequences:** only the uncertainty due to the extent of the feature (GBP §3.4.1) is
  computed; other sources of uncertainty are not added.
- **References:** `5fdfcb2`; [methods.md: Concepts](methods.md#concepts).

## D2. Corrected center: SEC centre, or a search among points of the feature

- **Date:** 2023-07-27 (`ef95fca`); first approach 2023-01-05 (`5fdfcb2`)
- **Status:** Accepted
- **Context:** the centre of the smallest enclosing circle (SEC) may fall outside the
  feature (concave polygons, lines, multipolygons). GBP requires the corrected center to
  lie on or within the feature (GBP §2.3.2, §2.3.3, §3.4.1; QRG §1.6.2).
- **Decision:** if the feature contains the SEC centre, use it. Otherwise choose, among a
  set of candidate points of the feature, the one with the smallest distance to the
  farthest vertex: first among a random sample of vertices (50) and the point nearest to
  the SEC centre, then among the vertices nearest (10) to that first choice.
- **History:** the first version (2023-01-05) moved the SEC centre to the nearest point
  of the feature, which follows the fallback wording of GBP §3.4.1 ("choose the point
  nearest to the center that is on the boundary"). On 2023-07-27 this was replaced by the
  candidate search ("sec approximation"). The point nearest to the SEC centre was added
  back to the candidates in the Python version (D10).
- **Rationale:** the nearest point does not in general minimise the radial; the search
  aims at the QRG §1.6.2 definition of the corrected center (the point that minimises the
  geographic radial). The code comments describe the search as a random first
  approximation improved by exploring neighbouring vertices. The reasons for the sample
  sizes (50, 10) were not recorded. The fixed random seed (42, Python version) makes
  results repeatable.
- **Consequences:** the radial is exact for the chosen centre but may be larger than the
  minimum: uncertainty can be overestimated, never underestimated (methods.md,
  [Corrected center searched among
  vertices](methods.md#corrected-center-searched-among-vertices)).
- **References:** `5fdfcb2`, `ef95fca`, `5acbb2e`; `flask_api/geopick.py:59-97,
  127-179`.

## D3. Distances computed in an azimuthal equidistant projection

- **Date:** 2023-05-24 (`af7a90e`)
- **Status:** Accepted
- **Context:** the SEC and the radial are computed with planar geometry, so the feature
  must first be projected. The first version (2023-01-05) used Web Mercator (EPSG:3857);
  a Lambert azimuthal equal-area projection centred on the feature was tried on
  2023-05-23 (`33b6add`) while solving a bug in the SEC.
- **Decision:** project the feature to an azimuthal equidistant (AEQD) projection centred
  on the centroid of the feature, compute there, and project the results back to
  EPSG:4326.
- **Rationale:** not stated in the commits; the change was made while solving a bug in
  the SEC (`33b6add`, "some progress towards solving mbc bug"). Known properties of the
  projections: Web Mercator distorts distances increasingly with latitude; an AEQD
  projection gives true distances from its origin, so centring it on the feature keeps
  distortion small for features that are small relative to the Earth. Why the centroid of
  the feature was taken as origin, rather than the SEC centre, was not recorded.
- **Consequences:** distances not measured from the origin are distorted, increasingly
  with the size of the feature; the antimeridian is not handled (methods.md, [Planar
  distances in a projection](methods.md#planar-distances-in-a-projection)). GBP gives no
  explicit rule on geodesic versus planar distances; it names Vincenty's formulae for the
  bounding-box method (§3.3.3).
- **References:** `33b6add`, `af7a90e`; `flask_api/geopick.py:24-37, 111-117`.

## D4. Simplification of geometries above 10 000 vertices

- **Date:** 2023-02-13 (`2314e1d`)
- **Status:** Accepted
- **Context:** very detailed geometries (e.g. administrative boundaries) can have many
  thousands of vertices.
- **Decision:** if a geometry has more than 10 000 vertices, simplify it with a tolerance
  of 500 m before computing the SEC. The R version read both values from `.env`
  (`MAX_PTS_PER_POLYGON`, `TOLERANCE`); the Python version (D10) hard-codes them.
- **Rationale:** performance: the R code describes the vertex limit as "for performance
  reasons" (`ef95fca`). The choice of 10 000 vertices and 500 m was not justified.
- **Consequences:** the radial can be underestimated by up to about 500 m, and the circle
  may not enclose the whole feature (methods.md, [Simplification of large
  geometries](methods.md#simplification-of-large-geometries)).
- **References:** `2314e1d`; `flask_api/geopick.py:9-10, 39-46`.

## D5. Point-radius spatial fit for polygons only

- **Date:** 2023-02-14 (`0ea9ee3`); checked 2023-06-23 (`a2b6128`)
- **Status:** Accepted
- **Context:** GBP §3.6 defines spatial fit as the ratio of the area of the new geometry
  to that of the original, undefined when the original is a point.
- **Decision:** `pointRadiusSpatialFit` = area of the circle / area of the feature,
  rounded to three decimals, for polygons and multipolygons; empty for lines and points.
- **Rationale:** lines and points have no area, so the ratio is undefined. GBP states the
  undefined case only for points; extending it to lines is GeoPick's reading.
- **Consequences:** for large features the area is affected by the projection (D3) and
  by simplification (D4).
- **References:** `0ea9ee3`, `a2b6128`; `flask_api/geopick.py:99-104`.

## D6. Footprint is the original geometry; footprint spatial fit 1 for polygons

- **Date:** not determined (present in 2.1.1)
- **Status:** Accepted
- **Context:** Darwin Core can carry the original shape as `footprintWKT`, with its own
  spatial fit (GBP §5.1).
- **Decision:** `footprintWKT` is the geometry as digitised or imported, in EPSG:4326;
  `footprintSpatialFit` is 1 for polygons (the footprint is the feature itself) and empty
  for lines and points.
- **Rationale:** a footprint identical to the original is an exact match, spatial fit 1
  (GBP §3.6). Why lines are left empty was not recorded; see
  [methods.md: Open points](methods.md#open-points).
- **References:** `flask_api/app.py:228-232`; `src/info.js:124-127`.

## D7. Output coordinates to 7 decimal places

- **Date:** 2023-01-20 (`1bc3955`)
- **Status:** Accepted
- **Context:** the corrected center is shown and exported in decimal degrees.
- **Decision:** round `decimalLatitude` and `decimalLongitude` to 7 decimals (previously
  6) and report `coordinatePrecision` = 0.0000001.
- **Rationale:** not recorded for the change from 6 to 7 decimals. 7 decimals
  correspond to about 1 cm at the equator, well below any radial GeoPick computes, so
  rounding adds no meaningful uncertainty. `coordinatePrecision` expresses the precision
  of the output coordinates (GBP §5.1).
- **References:** `1bc3955`; `flask_api/app.py:237-239`; `src/info.js:192-193`.

## D8. WGS84 (EPSG:4326) for input and output

- **Date:** 2023-01-05 (first version)
- **Status:** Accepted
- **Context:** geometries come from a web map, WKT or the API.
- **Decision:** inputs are assumed to be longitude–latitude in EPSG:4326; outputs report
  `geodeticDatum` and `footprintSRS` as `EPSG:4326`. The API rejects coordinates outside
  the valid ranges of longitude and latitude.
- **Rationale:** the web map works in WGS84 coordinates; GBP §2.5 recommends recording
  the CRS as an EPSG code.
- **References:** `flask_api/app.py:71-103, 240, 245`.

## D9. `georeferenceProtocol` cites the Georeferencing Quick Reference Guide

- **Date:** not determined (present in 2.1.1)
- **Status:** Accepted
- **Context:** Darwin Core asks for a citation of the protocol used (GBP §5.1). GBP itself
  "should not be cited as a georeferencing protocol" (GBP, Introduction).
- **Decision:** `georeferenceProtocol` = "Georeferencing Quick Reference Guide (Zermoglio
  et al. 2020, https://doi.org/10.35035/e09p-h128)".
- **Rationale:** the QRG is the protocol GeoPick follows; QRG §1.5 asks for its citation
  when it is used unaltered.
- **Consequences:** GeoPick's automated search for the corrected center (D2) differs
  from the QRG's manual procedure; whether to say so in the protocol or remarks is an open
  point ([methods.md](methods.md#open-points)). The string is hard-coded in two places.
- **References:** `flask_api/app.py:249`; `src/info.js:106, 149-150`.

## D10. Algorithm ported from R to Python

- **Date:** 2023-10-31 to 2023-11-17 (`5acbb2e` … `d964c3b`)
- **Status:** Accepted
- **Context:** the first API was written in R (`R/geopick_api.R`, sf).
- **Decision:** reimplement the algorithm in Python (geopandas, shapely, pyproj) and
  serve it from the Flask API.
- **Rationale:** not recorded in the repository.
- **Consequences:** the Python version was checked against the R version on test
  geometries ("same results as R version", `7c434ce`). Differences found since:
  the R version combined all features into one geometry (`st_combine`) and read the
  simplification settings from `.env` (D4); the Python version does neither, and its AEQD
  definition adds the WGS84 ellipsoid to the sphere of the R version (D3).
- **References:** `5acbb2e`, `7c434ce`, `69582e7`, `d964c3b`.
