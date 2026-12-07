# How GeoPick computes a georeference

This document describes how GeoPick turns a digitised locality into a point-radius
georeference and the Darwin Core terms it returns. It is the methods reference for the
application: the GeoPickNB notebook illustrates the same method step by step.

It describes **GeoPick 2.1.1 as implemented** (commit `1907982`), not as intended. Where
the implementation departs from the Georeferencing Best Practices or has known
limitations, this is stated in [Known limitations](#known-limitations). Line references
(`geopick.py:NN`) are to `flask_api/geopick.py` at that commit. Why the method works
this way, and when each choice was made, is recorded in [decisions.md](decisions.md);
how the application's components fit together, in [architecture.md](architecture.md).

References:

- **GBP**: Chapman AD & Wieczorek JR (2020) *Georeferencing Best Practices*. Copenhagen:
  GBIF Secretariat. https://doi.org/10.15468/doc-gg7h-s853
- **QRG**: Zermoglio PF, Chapman AD, Wieczorek JR, Luna MC & Bloom DA (2020)
  *Georeferencing Quick Reference Guide*. Copenhagen: GBIF Secretariat.
  https://doi.org/10.35035/e09p-h128

Section numbers below are those of the online versions at docs.gbif.org (GBP page
revision of 2025-07-10; QRG v1.0, December 2020).

## Contents

1. [Concepts](#concepts)
2. [Inputs](#inputs)
3. [Point-radius computation](#point-radius-computation)
4. [Spatial fit](#spatial-fit)
5. [Darwin Core output](#darwin-core-output)
6. [Known limitations](#known-limitations)
7. [Open points](#open-points)

## Concepts

GeoPick implements the **point-radius method** (GBP §3.3.2): a locality is described by a
point, the *corrected center*, and a radius, the *geographic radial*, that encloses the
whole locality.

- **Smallest enclosing circle (SEC):** the circle with the smallest radius that contains
  the whole feature (GBP glossary). In the code and the API it is called the *minimum
  bounding circle* (`mbc`).
- **Corrected center:** "the point within a location, or on its boundary, that minimizes
  the geographic radial of the location" (QRG §1.6.2). When the centre of the SEC lies on
  or within the feature, it is the corrected center. When it does not (a crescent, most
  lines, some multipolygons), the corrected center must be a point of the feature, and its
  circle is larger than the SEC (GBP §2.3.3, §3.4.1; for paths GBP §2.3.2).
- **Geographic radial:** "the distance from the corrected center of a location to the
  furthest point on the geographic boundary of that location" (GBP glossary). It is the
  value of `coordinateUncertaintyInMeters` (QRG §1.5).
- **Spatial fit:** how well the circle matches the original feature (GBP §3.6); see
  [Spatial fit](#spatial-fit).

GeoPick computes only the uncertainty due to the extent of the feature (GBP §3.4.1).
Other sources of uncertainty (datum, coordinate precision of a source, map scale, offsets;
GBP §3.4.2–§3.4.8) are not added. A user who knows of them can record them in
`georeferenceRemarks`.

## Inputs

A locality enters GeoPick in one of three ways:

- digitised on the map (Leaflet Draw);
- pasted as WKT, or taken from a Nominatim place search;
- sent to the API endpoint `POST /v1/georeference-dwc` as WKT.

Coordinates are longitude–latitude in WGS84 (EPSG:4326). The API rejects geometries with a
longitude outside [−180, 180] or a latitude outside [−90, 90] (`app.py:72-103`); it does
not otherwise check the CRS.

Supported geometry types:

| Type | Handled by | Result |
|---|---|---|
| Point (with or without a radius) | browser only (`src/map.js`) | the point and the radius the user gives; nothing is computed |
| LineString, MultiLineString | API | point-radius computed |
| Polygon, MultiPolygon | API | point-radius computed |
| MultiPoint, GeometryCollection, polygons with holes | — | rejected by the web interface (`src/map.js:155-158`) |

The algorithm is written for **one feature**. How it behaves when several features are
sent together is not defined (see [Open points](#open-points)).

## Point-radius computation

`get_georeference()` (`geopick.py:106-189`) does the following. All distances and areas
are computed in metres, in a planar projection.

### 1. Project to an azimuthal equidistant projection

The geometry's centroid is computed in EPSG:4326 (`geopick.py:112`), and an azimuthal
equidistant (AEQD) projection is defined with its origin at that centroid
(`get_proj_aeqd()`, `geopick.py:24-37`). The geometry is projected to it
(`geopick.py:116`).

*Why:* in AEQD, distances measured from the projection's origin are true; the SEC can then
be computed with planar geometry. Distances between points away from the origin are
distorted, increasingly with the size of the feature (see
[Planar distances in a projection](#planar-distances-in-a-projection)).

### 2. Simplify large geometries

If the geometry has more than 10 000 vertices, it is simplified with a tolerance of 500 m
(`simplify_geometry()`, `geopick.py:9-10, 39-46`). All later steps use the simplified
geometry. See [Simplification of large geometries](#simplification-of-large-geometries).

### 3. Smallest enclosing circle

The SEC of the projected geometry and its centre are computed
(`geopandas.GeoSeries.minimum_bounding_circle()`, `geopick.py:15-22, 123-124`).

### 4a. SEC centre on or within the feature

If the feature contains the SEC centre (`geopick.py:48-50, 127`), that centre is the
corrected center. The radial is the distance from the centre to the SEC boundary
(`geopick.py:129-136`). This is the minimum possible radial, as GBP requires.

For lines this case practically never occurs: a point lies on a line only exactly.

### 4b. SEC centre outside the feature

Otherwise GeoPick searches for the point of the feature with the smallest radial among a
set of candidate points (`geopick.py:137-179`):

1. **Candidates:** a random sample of 50 of the feature's vertices (all of them if there
   are 50 or fewer; fixed seed 42, so the result is repeatable), plus the point of the
   feature nearest to the SEC centre (`geopick.py:59-76, 141-149`).
2. **First approximation:** for each candidate, the distance to the farthest vertex of the
   feature is computed; the candidate with the smallest such distance is kept
   (`get_minimum_distance_candidate()`, `geopick.py:78-88, 152-157`). The distance is
   rounded to the metre (`geopick.py:86`).
3. **Second approximation:** the same is done for the 10 vertices nearest to the first
   approximation (`get_nearest_n_vertices()`, `geopick.py:90-97, 160-166`).
4. The approximation with the smaller radial is returned as the corrected center
   (`geopick.py:168-176`).

The farthest point of a line or polygon from any point is always one of its vertices, so
the radial computed for the chosen centre is its true radial (in the projection). The
chosen centre is not guaranteed to be the one with the minimum radial, because only
vertices and one nearest point are tried; the radial may therefore be larger than
necessary, never smaller (see
[Corrected center searched among vertices](#corrected-center-searched-among-vertices)).

This search differs from the manual procedures of the QRG (Appendix B, "Complex concave
feature, center outside the feature"; §2.1.3.3 for paths), which are meant to be done by
hand; it pursues the same goal, the corrected center as defined in QRG §1.6.2.

### 5. Back to WGS84

The corrected center and the circle are projected back to EPSG:4326
(`geopick.py:184-186`). The circle is returned as a polygon (`mbc`, `sec_representation`)
for display. See [Displayed circle off-centre](#displayed-circle-off-centre).

### Rounding of the radial

| Where | Rounding | Code |
|---|---|---|
| Case 4b, during the search | to the metre (half-to-even) | `geopick.py:86` |
| Web interface (`POST /v1/sec`) | to the metre (half-to-even) | `geopick.py:195` |
| API (`POST /v1/georeference-dwc`) | to 0.1 m | `app.py:241` |

The same geometry can therefore get a slightly different `coordinateUncertaintyInMeters`
in the web interface and in the API. Rounding to the nearest value, rather than up, can
make the circle up to 0.5 m smaller than the feature requires (see
[Open points](#open-points)).

## Spatial fit

GBP §3.6 defines the spatial fit of a georeference as the ratio of the area of the new
geometry (here, the circle) to the area of the original, if the new geometry encloses the
original; 0 if it does not; 1 for an exact match; undefined if the original is a point.

GeoPick computes (`get_spatial_fit()`, `geopick.py:99-104`):

    pointRadiusSpatialFit = π · radial² / area(feature)

for polygons and multipolygons, rounded to three decimals, with the area of the feature as
projected (and possibly simplified) in step 1–2. The circle is constructed to enclose the
feature, so 0 is never returned. For lines and points the value is left empty: their area
is zero, so the ratio is undefined. GBP §3.6 states the undefined case only for points;
treating lines the same way is GeoPick's reading.

## Darwin Core output

`POST /v1/georeference-dwc` (`app.py:199-259`) returns the Darwin Core terms below, and
the web interface copies the same terms to the clipboard as tab-separated text
(`src/info.js:12-30, 104-154`). Definitions are those of GBP §5.1 unless noted.

| Term | Value in GeoPick | Notes |
|---|---|---|
| `locationID` | `geopick-…` identifier built from the version, a UTC timestamp and a random number | `app.py:66-69`, `src/info.js:40-46` |
| `locality` | as entered by the user | |
| `decimalLatitude`, `decimalLongitude` | corrected center, EPSG:4326, rounded to 7 decimals | |
| `geodeticDatum` | `EPSG:4326` | GBP §2.5 recommends an EPSG code. The clipboard text writes it in lower case (`src/info.js:105`) |
| `coordinateUncertaintyInMeters` | the geographic radial (QRG §1.5) | rounding: see above |
| `coordinatePrecision` | `0.0000001` | precision of the output coordinates (7 decimals; GBP §5.1) |
| `pointRadiusSpatialFit` | see [Spatial fit](#spatial-fit) | |
| `footprintWKT` | the original feature as WKT | |
| `footprintSRS` | `EPSG:4326` | |
| `footprintSpatialFit` | `1` for polygons (the footprint is the feature itself); empty for lines and points | |
| `georeferencedBy` | as entered by the user | |
| `georeferencedDate` | UTC time of the request (API) or of the copy (web) | |
| `georeferenceProtocol` | `Georeferencing Quick Reference Guide (Zermoglio et al. 2020, https://doi.org/10.35035/e09p-h128)` | hard-coded twice (`app.py:249`, `src/info.js:105,148-149`); QRG §1.5 asks for this citation when its protocol is used unaltered |
| `georeferenceSources` | `GeoPick v.<version>` | |
| `georeferenceRemarks` | as entered by the user | |

The API adds two terms that are not Darwin Core: `sec_representation` (the circle as a
GeoJSON polygon) and `shareLink` (a link that reopens the georeference in GeoPick).

## Known limitations

These are known in 2.1.1 and will be addressed, each with its own decision, in a later
release.

### Displayed circle off-centre

When the second approximation of step 4b wins, the circle returned for display is
centred on the first approximation instead of the second (`geopick.py:165`). The
coordinates and the radial are correct; only the drawn circle (`mbc`,
`sec_representation`) is off-centre.

### Simplification of large geometries

Above 10 000 vertices, simplification with a 500 m tolerance (step 2) moves vertices by up
to 500 m. The radial and the spatial fit are computed on the simplified geometry, so the
radial can be **underestimated** by up to about 500 m, and the circle may not enclose the
whole feature. The settings `MAX_PTS_PER_POLYGON` and `TOLERANCE` in `.env_example` are not
read; the values are hard-coded.

### Planar distances in a projection

Distances are planar in an AEQD projection centred on the centroid of the feature, not on
the corrected center. Distances not measured from the projection's origin are distorted,
and the distortion grows with the extent of the feature; its size for large features has
not been quantified yet. The projection's areas are not equal-area either, which affects
the spatial fit of large features. Features crossing the antimeridian are not handled. The
projection definition combines a sphere (`+R=6371000`) with the WGS84 ellipsoid
(`geopick.py:32-34`); which of the two pyproj applies has not been checked.

### Corrected center searched among vertices

The corrected center is searched among vertices and one nearest point only (step 4b). The
radial is exact for the chosen centre but not necessarily the minimum: it can overestimate
the uncertainty, never underestimate it. A comparison against a brute-force geodesic
reference is planned.

### Other known issues

- Geometries smaller than about 20 m: the circle has been observed not to fit the feature
  (cases at 10 m in Copenhagen, Cardedeu and Quito). The cause is not known yet.

## Open points

Questions on the method that the code does not answer. Each will be settled by an entry
in `docs/decisions.md`.

- **Rounding of the radial:** nearest metre (web) or 0.1 m (API), half-to-even, instead of
  rounding up (cf. GBP §3.4.3, where example uncertainties are rounded up).
- **Several features:** some steps use only the first feature (`geopick.py:20, 100-101`),
  others all of them (`geopick.py:49, 53`).
- **`footprintSpatialFit` for lines:** left empty, although the footprint is the line
  itself.
- **`georeferenceProtocol`:** the QRG is cited as if its protocol were used unaltered;
  GeoPick's search for the corrected center (step 4b) is an automated variant of it.
