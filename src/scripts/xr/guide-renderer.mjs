/**
 * ==========================================================================
 * Module       : xr/guide-renderer.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.6.0
 * Description  : Draws the guidance over the camera in the phone's WebXR
 *                session, with raw WebGPU only (no library): the 3D
 *                arrow in front of the eyes, the chevrons on the floor along
 *                the route and the destination pin (guidance/ar-guide.mjs
 *                says what and where). One pipeline, two instanced meshes,
 *                a depth buffer per view; each view's projection and view
 *                matrices come from WebXR (XRView), so the drawing stays
 *                fixed in the room as the phone moves. Colours are
 *                premultiplied by alpha, as the AR compositor expects.
 * ==========================================================================
 */

import { ARROW_MESH, CHEVRON_MESH } from '../guidance/ar-guide.mjs';

const MAX_INSTANCES = 48;
const FLOATS_PER_INSTANCE = 12;   // place (x, y, z, yaw), colour (r, g, b, a), (pitch, scale, 0, 0)

const SHADER = /* wgsl */ `
struct View { proj: mat4x4f, view: mat4x4f };
@group(0) @binding(0) var<uniform> u: View;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) color: vec4f,
};

@vertex
fn vs(@location(0) vertex: vec4f, @location(1) place: vec4f, @location(2) color: vec4f, @location(3) extra: vec4f) -> Out {
  var p = vertex.xyz * extra.y;
  let cp = cos(extra.x);
  let sp = sin(extra.x);
  p = vec3f(p.x, p.y * cp - p.z * sp, p.y * sp + p.z * cp);
  let cy = cos(place.w);
  let sy = sin(place.w);
  p = vec3f(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
  var out: Out;
  out.position = u.proj * u.view * vec4f(p + place.xyz, 1.0);
  out.color = vec4f(color.rgb * vertex.w * color.a, color.a);
  return out;
}

@fragment
fn fs(input: Out) -> @location(0) vec4f {
  return input.color;
}
`;

export class GuideRenderer {
  /**
   * @param {GPUDevice} device
   * @param {GPUTextureFormat} format – The projection layer's colour format.
   */
  constructor(device, format) {
    this.device = device;
    const module = device.createShaderModule({ code: SHADER });
    this.pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module,
        entryPoint: 'vs',
        buffers: [
          { arrayStride: 16, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }] },
          {
            arrayStride: FLOATS_PER_INSTANCE * 4,
            stepMode: 'instance',
            attributes: [
              { shaderLocation: 1, offset: 0, format: 'float32x4' },
              { shaderLocation: 2, offset: 16, format: 'float32x4' },
              { shaderLocation: 3, offset: 32, format: 'float32x4' }
            ]
          }
        ]
      },
      fragment: {
        module,
        entryPoint: 'fs',
        targets: [{
          format,
          blend: {
            color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }
          }
        }]
      },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' }
    });
    this.meshes = {
      arrow: this.#mesh(ARROW_MESH),
      chevron: this.#mesh(CHEVRON_MESH)
    };
    this.instances = device.createBuffer({ size: MAX_INSTANCES * FLOATS_PER_INSTANCE * 4, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.instanceData = new Float32Array(MAX_INSTANCES * FLOATS_PER_INSTANCE);
    this.views = [];   // per XR view: uniform buffer, bind group, depth texture
  }

  #mesh({ vertices, indices }) {
    const device = this.device;
    const vertexBuffer = device.createBuffer({ size: vertices.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(vertexBuffer, 0, vertices);
    // Index buffers are padded to 4 bytes
    const padded = new Uint16Array(Math.ceil(indices.length / 2) * 2);
    padded.set(indices);
    const indexBuffer = device.createBuffer({ size: padded.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(indexBuffer, 0, padded);
    return { vertexBuffer, indexBuffer, count: indices.length };
  }

  #view(index, width, height) {
    let slot = this.views[index];
    if (!slot) {
      const uniform = this.device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      slot = {
        uniform,
        bindGroup: this.device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uniform } }] }),
        depth: null
      };
      this.views[index] = slot;
    }
    if (!slot.depth || slot.depth.width !== width || slot.depth.height !== height) {
      slot.depth?.destroy();
      slot.depth = this.device.createTexture({ size: [width, height], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    }
    return slot;
  }

  /**
   * Uploads this frame's instances (guideInstances()), grouped by mesh.
   * @returns {{mesh:string, first:number, count:number}[]} Draw ranges.
   */
  prepare(items) {
    const ranges = [];
    let n = 0;
    for (const mesh of Object.keys(this.meshes)) {
      const first = n;
      for (const item of items) {
        if (item.mesh !== mesh || n >= MAX_INSTANCES) continue;
        this.instanceData.set([item.x, item.y, item.z, item.yaw, ...item.color, item.pitch, item.scale, 0, 0], n * FLOATS_PER_INSTANCE);
        n++;
      }
      if (n > first) ranges.push({ mesh, first, count: n - first });
    }
    if (n) this.device.queue.writeBuffer(this.instances, 0, this.instanceData, 0, n * FLOATS_PER_INSTANCE);
    return ranges;
  }

  /**
   * Draws into one view of the projection layer (cleared to transparent:
   * the camera image shows through everywhere else).
   * @param {GPUCommandEncoder} encoder
   * @param {GPUTextureView} colorView – The view's sub-image.
   * @param {XRView} view – Its projection and transform.
   * @param {number} index – View index (one per eye / camera).
   * @param {{width:number, height:number}} size – Sub-image texture size.
   * @param {{x:number, y:number, width:number, height:number}|null} viewport – The view's part of it.
   * @param {Object[]} ranges – prepare() result.
   */
  draw(encoder, colorView, view, index, size, viewport, ranges) {
    const slot = this.#view(index, size.width, size.height);
    const matrices = new Float32Array(32);
    matrices.set(view.projectionMatrix, 0);
    matrices.set(view.transform.inverse.matrix, 16);
    this.device.queue.writeBuffer(slot.uniform, 0, matrices);
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: colorView, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }],
      depthStencilAttachment: { view: slot.depth.createView(), depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'discard' }
    });
    if (ranges.length) {
      if (viewport && viewport.width) pass.setViewport(viewport.x, viewport.y, viewport.width, viewport.height, 0, 1);
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, slot.bindGroup);
      pass.setVertexBuffer(1, this.instances);
      for (const { mesh, first, count } of ranges) {
        const { vertexBuffer, indexBuffer, count: indexCount } = this.meshes[mesh];
        pass.setVertexBuffer(0, vertexBuffer);
        pass.setIndexBuffer(indexBuffer, 'uint16');
        pass.drawIndexed(indexCount, count, 0, 0, first);
      }
    }
    pass.end();
  }
}
