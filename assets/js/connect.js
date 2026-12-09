/**
 * Signup form of the connection screen (AlphaRecall_Connect, hand-written): a reason under
 * each wrong field on submit, cleared as soon as the field is right. Same rules as
 * AlphaRecall_Connect::validate_billing() and the API (app/billing_details.py): partita IVA
 * of 11 digits with its check digit (optional "IT" prefix and spaces), CAP of 5 digits,
 * province of 2 letters, both checkboxes ticked. The messages come from the form's
 * data-messages attribute, in the site's language. The server checks again.
 */
(function () {
  function vatOk(raw) {
    var v = String(raw || "").replace(/[\s.\-]+/g, "").toUpperCase();
    if (v.indexOf("IT") === 0) v = v.slice(2);
    if (!/^\d{11}$/.test(v) || v === "00000000000") return false;
    var sum = 0;
    for (var i = 0; i < 10; i++) {
      var d = +v[i];
      if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
      sum += d;
    }
    return (10 - (sum % 10)) % 10 === +v[10];
  }
  function clean(value) { return String(value || "").replace(/\s+/g, " ").trim(); }
  function check(field, value, msg) {
    var v = clean(value);
    switch (field) {
      case "company_name": return v.length >= 2 ? "" : msg.required.company_name;
      case "vat_number": return v === "" ? msg.required.vat_number : (vatOk(v) ? "" : msg.vat);
      case "street": return v.length >= 3 ? "" : msg.required.street;
      case "postal_code": return /^\d{5}$/.test(v) ? "" : msg.required.postal_code;
      case "city": return v.length >= 2 ? "" : msg.required.city;
      case "province": return /^[A-Za-z]{2}$/.test(v) ? "" : msg.required.province;
      case "country": return v.length >= 2 ? "" : msg.required.country;
    }
    return "";
  }
  function show(input, key, message) {
    var line = document.getElementById("alpharecall-error-" + key);
    if (line) { line.textContent = message; line.hidden = !message; }
    if (message) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
  }
  function boxes(form) {
    return [["alpharecall_agree", "agree"], ["alpharecall_clauses", "clauses"]].map(function (pair) {
      return { input: form.querySelector('input[name="' + pair[0] + '"]'), key: pair[1] };
    }).filter(function (b) { return b.input; });
  }
  document.querySelectorAll("form.ar-connect-form").forEach(function (form) {
    var msg;
    try { msg = JSON.parse(form.getAttribute("data-messages") || "{}"); } catch (e) { return; }
    if (!msg.required) return;
    var fields = form.querySelectorAll("input[data-field]");
    fields.forEach(function (input) {
      var key = input.getAttribute("data-field");
      input.addEventListener("input", function () {
        if (input.getAttribute("aria-invalid") === "true") show(input, key, check(key, input.value, msg));
      });
      input.addEventListener("blur", function () {
        if (input.value.trim() !== "" || input.getAttribute("aria-invalid") === "true") show(input, key, check(key, input.value, msg));
      });
    });
    boxes(form).forEach(function (b) {
      b.input.addEventListener("change", function () { if (b.input.checked) show(b.input, b.key, ""); });
    });
    form.addEventListener("submit", function (event) {
      var first = null;
      fields.forEach(function (input) {
        var key = input.getAttribute("data-field");
        var message = check(key, input.value, msg);
        show(input, key, message);
        if (message && !first) first = input;
      });
      boxes(form).forEach(function (b) {
        var message = b.input.checked ? "" : msg.box;
        show(b.input, b.key, message);
        if (message && !first) first = b.input;
      });
      if (first) { event.preventDefault(); first.focus(); }
    });
  });
})();
