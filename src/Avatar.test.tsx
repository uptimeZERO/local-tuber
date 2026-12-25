import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Avatar } from "./Avatar";
it("preloads both states and shows one without desktop APIs", () => {
  for (const speaking of [false, true]) {
    const html = renderToStaticMarkup(<Avatar speaking={speaking} revision={1} />);
    const images = html.match(/<img[^>]+>/g)!;
    expect(images).toHaveLength(2);
    expect(images[0].includes("hidden")).toBe(speaking);
    expect(images[1].includes("hidden")).toBe(!speaking);
  }
});
