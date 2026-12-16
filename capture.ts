export async function downloadArchitecture(
  canvas: HTMLElement,
  filename: string,
) {
  const viewport = canvas.querySelector<HTMLElement>(".react-flow__viewport");
  if (!viewport) throw Error("Architecture viewport unavailable");

  await document.fonts.ready;
  const origin = viewport.getBoundingClientRect();
  const zoom = new DOMMatrixReadOnly(getComputedStyle(viewport).transform).a;
  const content = Array.from(
    viewport.querySelectorAll(
      ".react-flow__node, .react-flow__edge-path, .react-flow__edge-textwrapper",
    ),
    (element) => element.getBoundingClientRect(),
  );
  if (!content.length || zoom <= 0)
    throw Error("Architecture bounds unavailable");

  const padding = 12;
  const left =
    (Math.min(...content.map((rect) => rect.left)) - origin.left) / zoom;
  const top =
    (Math.min(...content.map((rect) => rect.top)) - origin.top) / zoom;
  const width = Math.ceil(
    (Math.max(...content.map((rect) => rect.right)) - origin.left) / zoom -
      left +
      padding * 2,
  );
  const height = Math.ceil(
    (Math.max(...content.map((rect) => rect.bottom)) - origin.top) / zoom -
      top +
      padding * 2,
  );
  const { toBlob } = await import("html-to-image");
  const blob = await toBlob(viewport, {
    width,
    height,
    backgroundColor: "#fff",
    pixelRatio: 2,
    style: {
      transform: `translate(${padding - left}px, ${padding - top}px)`,
    },
    filter: (node) =>
      !(
        node instanceof Element &&
        node.matches(
          "button, .react-flow__handle, .react-flow__edge-interaction",
        )
      ),
  });
  if (!blob?.size) throw Error("Architecture export unavailable");

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
