// Renders react-icons to PNG data URIs for pptxgenjs.
const React = require("react");
const ReactDOMServer = require("react-dom/server");
const sharp = require("sharp");
const fa = require("react-icons/fa");

const cache = new Map();
async function icon(name, color = "#FFFFFF", size = 256) {
  const key = `${name}|${color}|${size}`;
  if (cache.has(key)) return cache.get(key);
  const Comp = fa[name];
  if (!Comp) throw new Error(`Unknown icon ${name}`);
  const svg = ReactDOMServer.renderToStaticMarkup(React.createElement(Comp, { color, size: String(size) }));
  const buf = await sharp(Buffer.from(svg)).png().toBuffer();
  const uri = "image/png;base64," + buf.toString("base64");
  cache.set(key, uri);
  return uri;
}
module.exports = { icon };
