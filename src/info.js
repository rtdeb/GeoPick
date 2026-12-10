// This script contains functionality related to the info side panel plus notification functions

const $ = require("jquery");
const { openDialog } = require("./dialog");
const p = require("../package.json");
const { convertToWK } = require("wkt-parser-helper");
const base_app_url = process.env.BASE_APP_URL;

// const map = require("./map");

const headers = [
  "locationID",
  "locality",
  "decimalLatitude",
  "decimalLongitude",
  "geodeticDatum",
  "coordinateUncertaintyInMeters",
  "coordinatePrecision",
  "pointRadiusSpatialFit",
  "footprintWKT",
  "footprintSRS",
  "footprintSpatialFit",
  "georeferencedBy",
  "georeferencedDate",
  "georeferenceProtocol",
  "georeferenceSources",
  "georeferenceRemarks",
  "shareLink",
];

const controls = [
  "centroid_x",
  "centroid_y",
  "radius_m",
  "d_geojson",
  "spatial_fit",
];

const generate_location_id = function () {
  const version = "v" + p.version;
  // UTC with milliseconds, colons replaced by hyphens: 2026-12-07T11-01-53.123Z
  const time_utc = new Date().toISOString().replace(/:/g, "-");
  const salt = Math.floor(Math.random() * 1000);
  const location_template = `geopick-${version}-${time_utc}-${salt}`;
  return location_template;
};

const set_location_id = function (locationid) {
  $("#location_id").val(locationid);
};

const set_share_link = function (locationid) {
  if (locationid != "") {
    const base_url = base_app_url === '' || base_app_url === null ? "/" : "/" + base_app_url;
    $("#georeference_url").val(      
      window.location.origin + base_url + "?locationid=" + locationid
    );
  } else {
    $("#georeference_url").val("");
  }
};

const empty_controls = function () {
  for (const c in controls) {
    if (
      $("#" + controls[c])
        .val()
        .trim() != ""
    ) {
      return false;
    }
  }
  return true;
};

const enable_validate_button = function (yesorno) {
  if (yesorno == true) {
    $("#validate_button_container").removeClass("disabled-div");
  } else {
    $("#validate_button_container").addClass("disabled-div");
  }
};

const enable_copy_button = function (yesorno) {
  if (yesorno == true) {
    $("#copy_buttons_container").removeClass("disabled-div");
    $("#cpdata").trigger("focus");
  } else {
    $("#copy_buttons_container").addClass("disabled-div");
  }
};

const clear_centroid_data = function () {
  controls.forEach(function (e) {
    $("#" + e).val("");
  });
  $("#locality_description").val("");
  // $('#georefeerncer_name').val('');
  $("#georeference_remarks").val("");
  $("#location_id").val("");
  $("#georeference_url").val("");
};

const format_georef_data = function (georef_data) {
  var template = `${georef_data.locationID}\t${georef_data.locality}\t${georef_data.decimalLatitude}\t${georef_data.decimalLongitude}\tepsg:4326\t${georef_data.coordinateUncertaintyInMeters}\t0.0000001\t${georef_data.pointRadiusSpatialFit}\t${georef_data.footprintWKT}\tepsg:4326\t${georef_data.footprintSpatialFit}\t${georef_data.georeferencedBy}\t${georef_data.georeferencedDate}\tGeoreferencing Quick Reference Guide (Zermoglio et al. 2020, https://doi.org/10.35035/e09p-h128)\t${georef_data.georeferenceSources}\t${georef_data.georeferenceRemarks}\t${georef_data.shareLink}`;
  return template;
};

const get_ui_data = function (yes_wkt) {
  let centroid_x = $("#centroid_x").val();
  let centroid_y = $("#centroid_y").val();
  let radius_m = $("#radius_m").val();
  let wkt = "";
  if (yes_wkt) {
    if ($("#d_geojson").val() == "") {
      wkt = "POINT (" + centroid_x + " " + centroid_y + ")";
    } else {
      wkt = $("#d_geojson").val();
    }
  }
  let date = new Date().toISOString();
  let pointRadiusSpatialFit = $("#spatial_fit").val();
  let footprintSpatialFit = 1;
  if (wkt.includes("LINESTRING") || wkt.includes("POINT")) {
    footprintSpatialFit = null;
  }
  let source_string = p.name + " v." + p.version;

  let georeferencer_name = $("#georeferencer_name").val();
  let georeference_remarks = $("#georeference_remarks").val();
  let locality = $("#locality_description").val();
  let link = $("#georeference_url").val();
  let locationid = $("#location_id").val();
  return {
    locationID: locationid,
    locality: locality,
    decimalLatitude: centroid_y,
    decimalLongitude: centroid_x,
    geodeticDatum: "EPSG:4326",
    coordinateUncertaintyInMeters: radius_m,
    coordinatePrecision: 0.0000001,
    pointRadiusSpatialFit: pointRadiusSpatialFit,
    footprintWKT: wkt,
    footprintSRS: "EPSG:4326",
    footprintSpatialFit: footprintSpatialFit,
    georeferencedBy: georeferencer_name,
    georeferencedDate: date,
    georeferenceProtocol:
      "Georeferencing Quick Reference Guide (Zermoglio et al. 2020, https://doi.org/10.35035/e09p-h128)",
    georeferenceSources: source_string,
    georeferenceRemarks: georeference_remarks,
    shareLink: link,
  };
};

const show_textual_data = function (parsed_json) {
  $("#locality_description").val(parsed_json.locality);
  $("#georeferencer_name").val(parsed_json.georeferencer_name);
  $("#georeference_remarks").val(parsed_json.georeference_remarks);
};

const do_copy_data = function (yes_headers, yes_wkt) {
  if (empty_controls()) {
    dialogWarning("Nothing to copy!");
    return;
  }

  const georef_data = get_ui_data(yes_wkt);
  var string_template = format_georef_data(georef_data);

  if (yes_headers) {
    copy_text(headers.join("\t") + "\n" + string_template, "Data copied to clipboard!");
  } else {
    copy_text(string_template, "Data copied to clipboard!");
  }
};

// Writes text to the clipboard and reports the outcome. Never throws.
// navigator.clipboard exists only in a secure context (HTTPS or localhost),
// and a write can also be refused, e.g. when the page does not have focus.
const copy_text = function (text, success_message) {
  if (!navigator.clipboard) {
    dialogError(
      "Could not copy to the clipboard: the browser allows it only over a secure connection (HTTPS)."
    );
    return;
  }
  navigator.clipboard
    .writeText(text)
    .then(function () {
      dialogSuccess(success_message);
    })
    .catch(function (error) {
      dialogError("Could not copy to the clipboard: " + error.message);
    });
};

const copy_latest_search = function (latest_search) {
  copy_text(latest_search, "Latest search copied to clipboard!");
};

const copy_share_link = function (share_link) {
  copy_text(share_link, "Share link copied to clipboard!");
};

const show_api_centroid_data_wkt = function (parsed_json, wkt) {
  const geometry = parsed_json.centroid.geometry.features[0].geometry;
  $("#centroid_x").val(geometry.coordinates[0].toFixed(7));
  $("#centroid_y").val(geometry.coordinates[1].toFixed(7));

  $("#radius_m").val(parsed_json.uncertainty);

  $("#spatial_fit").val(parsed_json.spatial_fit);

  $("#d_geojson").val(wkt);
};

const show_api_centroid_data = function (parsed_json, geom) {
  const geometry = parsed_json.centroid.geometry.features[0].geometry;
  $("#centroid_x").val(geometry.coordinates[0].toFixed(7));
  $("#centroid_y").val(geometry.coordinates[1].toFixed(7));

  $("#radius_m").val(parsed_json.uncertainty);

  $("#spatial_fit").val(parsed_json.spatial_fit);

  /* The following if code is cumbersome in order to deal with inconsistencies in the geom variable between lines and polygons. For lines we needed to build the MULTILINESTRING wkt ourselves beacause the convertToWK did not like. When lines, geom arrives as an array of LINESTRINGs instead of a MULTILINESTRING, while for polygons, geom already arrives as MULTIPOLYGON, and, in this latter case, convertToWK works.
   */
  if (geom.length == 1) {
    wkt = convertToWK(geom[0]);
  } else {
    if (typeof geom.type == "undefined") {
      if (geom[0].geometry.type == "LineString") {
        const coordinates = geom
          .map(
            (geom) =>
              "(" +
              geom.geometry.coordinates
                .map((pair) => pair.join(" "))
                .join(", ") +
              ")"
          )
          .join(", ");
        wkt = "MULTILINESTRING (" + coordinates + ")";
      }
    } else {
      if (geom.geometry.type == "MultiPolygon") {
        wkt = convertToWK(geom);
      }
    }
  }
  $("#d_geojson").val(wkt);
  set_share_link("");
  set_location_id("");
};

const presentConfirmResetValidation = function (event) {
  if ($("#location_id").val() != "") {
    event.preventDefault();
    const message =
      "You are about to change either the 'Locality', 'Georeferenced by' or 'Georeference remarks' on a georeference that has already been validated. If you continue, you will have to validate again the record and it will be considered a different georeference. Do you want to continue?";
    dialogConfirm(message);
  }
};

const show_centroid_data = function (lat, lng, radius) {
  $("#centroid_x").val(lng.toFixed(7));
  $("#centroid_y").val(lat.toFixed(7));
  if (radius === null) {
    $("#radius_m").val = "";
  } else {
    $("#radius_m").val(radius.toFixed(0));
  }
};

const showShareLink = function (shareLink) {
  $("#showShareLink").show();
};

// Notification
const dialogConfirm = function (message) {
  const buttons = [["ok", "OK"], ["cancel", "Cancel"]];
  openDialog("warning", "Warning!", message, buttons).then(function (answer) {
    if (answer === "ok") {
      set_share_link("");
      set_location_id("");
      enable_copy_button(false);
    }
  });
};
// Closes itself after autoCloseMs, if given (the callers pass 3–10 s)
const dialogError = function (message, autoCloseMs) {
  openDialog("error", "Error!", message, [["ok", "OK"]], autoCloseMs);
};
const dialogWhatsNew = function (title, message) {
  openDialog("info", title, message, [["ok", "OK"]]);
};

const dialogSuccess = function (message) {
  openDialog("success", "Success!", message, [["ok", "OK"]], 2000);
};
const dialogWarning = function (message) {
  openDialog("warning", "Warning!", message, [["ok", "OK"]]);
};

clear_centroid_data();

module.exports = {
  dialogError,
  dialogSuccess,
  dialogWarning,
  dialogWhatsNew,
  clear_centroid_data,
  show_api_centroid_data,
  show_api_centroid_data_wkt,
  show_centroid_data,
  do_copy_data,
  get_ui_data,
  copy_latest_search,
  showShareLink,
  show_textual_data,
  set_share_link,
  copy_share_link,
  generate_location_id,
  set_location_id,
  // enable_validate_button,
  enable_copy_button,
  presentConfirmResetValidation,
};
