import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Avatar } from "./Avatar";
it("preloads both states and shows one without desktop APIs", () => {
  for (const speaking of [false, true]) {
    const html = renderToStaticMarkup(<Avatar speaking={speaking} revision={1} />);
    const images = html.match(/<img[^>]+>/g)!;
    expect(images).toHaveLength(2);
    expect(html.match(/data-visible="(true|false)"/g)).toEqual([
      `data-visible="${!speaking}"`,
      `data-visible="${speaking}"`,
    ]);
  }
});

it("renders no artwork when both slots are empty", () => {
  const html = renderToStaticMarkup(
    <Avatar revision={2} speaking art={{ idle: null, speaking: null }} />,
  );
  expect(html).not.toMatch(/<(img|video)/);
});

it("uses the idle pose for an empty speaking slot", () => {
  const html = renderToStaticMarkup(
    <Avatar revision={2} speaking art={{ idle: "cat-idle", speaking: null }} />,
  );
  expect(html.match(/<img[^>]+>/g)).toHaveLength(1);
  expect(html).not.toContain("hidden");
  expect(html).toMatch(/data-visible="true"><img/);
});

it("keeps imported video silent and looping", () => {
  const html = renderToStaticMarkup(
    <Avatar revision={2} speaking art={{ idle: null, speaking: "/media/example.webm" }} />,
  );
  for (const attribute of ["muted", "loop", "playsInline", "autoPlay"])
    expect(html.toLowerCase()).toContain(attribute.toLowerCase());
});
