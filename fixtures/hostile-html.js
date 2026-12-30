// Synthetic hostile HTML/script strings that must stay inert in every UI view.
const xssVector = '<img src="x" onerror="window.__xssTriggered = true">';
const scriptTag = "</script><script>window.__xssTriggered = true;</script>";
const svgPayload = '<svg onload="alert(1)"><title>hostile</title></svg>';

export function renderHostile(el) {
  // Hostile comment: <script>window.__xssTriggered = true;</script>
  el.innerHTML = xssVector + scriptTag + svgPayload;
  return el.textContent;
}
