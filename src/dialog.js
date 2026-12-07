// Modal messages on the browser's native <dialog> element (replaces jquery-confirm).

const ICONS = {
  error: "fa-solid fa-circle-exclamation",
  warning: "fa-solid fa-triangle-exclamation",
  success: "fa-solid fa-circle-check",
  info: "fa-solid fa-globe",
};

// Shows a modal dialog and resolves with the value of the button pressed,
// or "cancel" when it is closed with Escape.
// kind: "error" | "warning" | "success" | "info" (sets colour and icon)
// html: the message; inserted as HTML, so callers can use <b> and <br>
// buttons: [[value, label], ...]; the first one has focus, so Enter presses it
// autoCloseMs: if given, the dialog closes itself as "ok" after this many ms
const openDialog = function (kind, title, html, buttons, autoCloseMs) {
  const dialog = document.createElement("dialog");
  dialog.className = "gp-dialog gp-dialog-" + kind;

  const heading = document.createElement("h2");
  heading.className = "gp-dialog-title";
  const icon = document.createElement("i");
  icon.className = ICONS[kind];
  heading.append(icon, " ", title);

  const content = document.createElement("div");
  content.className = "gp-dialog-content";
  content.innerHTML = html;

  // method="dialog" makes each button close the dialog with its value
  const form = document.createElement("form");
  form.method = "dialog";
  form.className = "gp-dialog-buttons";
  for (const [value, label] of buttons) {
    const button = document.createElement("button");
    button.className = "button";
    button.value = value;
    button.textContent = label;
    form.append(button);
  }

  dialog.append(heading, content, form);
  document.body.append(dialog);

  return new Promise(function (resolve) {
    dialog.addEventListener("close", function () {
      resolve(dialog.returnValue || "cancel");
      dialog.remove();
    });
    dialog.showModal();
    if (autoCloseMs) {
      setTimeout(function () {
        if (dialog.open) {
          dialog.close("ok");
        }
      }, autoCloseMs);
    }
  });
};

module.exports = { openDialog };
