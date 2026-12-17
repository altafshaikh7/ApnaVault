import { render } from './render.js';
self.onmessage = ({ data: { source, settings, max } }) => {
  try {
    const image = render(source, settings, max);
    self.postMessage(image, { transfer: [image.data.buffer] });
  } catch {
    self.postMessage(null);
  }
};
