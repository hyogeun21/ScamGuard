export function node(tag, text, className) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

export function button(label, click, className, disabled = false) {
  const element = node("button", label, className);
  element.type = "button";
  element.disabled = disabled;
  element.addEventListener("click", click);
  return element;
}

export function card(title, body, className = "") {
  const section = node("section", null, "sg-invest-card " + className);
  section.append(node("h4", title), node("p", body, "sg-invest-prose"));
  return section;
}

export function closeButton(close) {
  const control = button("×", close, "sg-common-close");
  control.setAttribute("aria-label", "조사창 닫기");
  return control;
}
