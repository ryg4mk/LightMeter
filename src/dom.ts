export const el = <T extends HTMLElement = HTMLElement>(id: string) => {
  const node = document.getElementById(id);
  if (!node) throw new Error('Missing element ' + id);
  return node as T;
};
export const input = (id: string) => el<HTMLInputElement>(id);
export const button = (id: string) => el<HTMLButtonElement>(id);
export const select = (id: string) => el<HTMLSelectElement>(id);
export const show = (id: string, visible: boolean) => { el(id).hidden = !visible; };
export const pressed = (id: string, on: boolean) => el(id).setAttribute('aria-pressed', String(on));
export function content(id: string, value: string) {
  const node = el(id);
  if (node.textContent !== value) node.textContent = value;
}
export function setValue(id: string, value: string | number) {
  const node = input(id);
  if (document.activeElement !== node && node.value !== String(value)) node.value = String(value);
}
export function escapeHTML(value: unknown) {
  return String(value).replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char] ?? char);
}

