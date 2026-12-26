import { fireEvent, screen } from "@testing-library/react"

/** Choose an option from one of the app's menus, as a keyboard user does. */
export const pick = (menu: string, option: string | RegExp): void => {
  // jsdom has no layout, so it leaves this out, and the menu calls it.
  Element.prototype.scrollIntoView ??= () => {}
  fireEvent.keyDown(screen.getByRole("combobox", { name: menu }), { key: "Enter" })
  fireEvent.keyDown(screen.getByRole("option", { name: option }), { key: "Enter" })
}
