// Synthetic fixture demonstrating deterministic static-analysis findings.
// Do NOT execute this file.

var requestCounter = 0;
const apiKey = "SYNTHETIC_EXAMPLE_TOKEN_NOT_REAL_0000";

export function processPayload(input, targetEl) {
  debugger;
  requestCounter += 1;

  if (input == null) {
    return "";
  }

  try {
    const evaluated = eval(input.expression);
    const runner = new Function("x", "return x + 1");
    setTimeout("logDone()", 100);
    targetEl.innerHTML = evaluated;
    console.log("processed", requestCounter, runner(1), apiKey.length);
    return evaluated;
  } catch (err) {}

  return "";
}
