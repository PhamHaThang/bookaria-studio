import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { ManifestPage } from '@/shared/contracts/manifest.schema';
import { configureSceneOrbit, stopSceneOrbit } from '@/shared/scene/camera-navigation';
import { attachStudioEnvironment, createPageLighting } from '@/shared/scene/page-lighting';
import type { PageRuntime } from '@/shared/scene-runtime/buildScene';
import { observeTheme } from '@/shared/theme/observe-theme';
import { beginDolly, type DollyStart, dragDolly } from '../../scene/model/dolly';
import {
    framePreviewViewport,
    type PreviewInsets,
    type PreviewViewport,
    previewInsets,
} from './preview-viewport';

export type PreviewView = {
    viewport?: PreviewViewport;
    projection?: { fov: number; zoom: number; near: number; far: number };
    position: [number, number, number];
    target: [number, number, number];
    up: [number, number, number];
    minDistance?: number;
    maxDistance?: number;
};

/** Studio host for the same PageRuntime used by the reader, with no authoring controls. */
export class LocalPreviewStage {
    readonly renderer: THREE.WebGLRenderer;
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(40, 1, 0.005, 10000);
    readonly controls: OrbitControls;
    private stopTheme: () => void;
    private ownsRenderer: boolean;
    private lighting = createPageLighting();
    private disposeEnv: () => void;
    private runtime: PageRuntime | null = null;
    private observer: ResizeObserver;
    private last = 0;
    private active = false;
    private interactive = true;
    private down: {
        x: number;
        y: number;
        id: number;
        button: number;
        moved: boolean;
        tap: boolean;
    } | null = null;
    private spaceHeld = false;
    private pointers = new Set<number>();
    private zoomDrag: { id: number; y: number; start: DollyStart } | null = null;
    private initial: PreviewView | undefined;
    private aspect = 1.4;
    private frameInsets?: PreviewInsets;
    private viewport?: PreviewViewport;
    private container: HTMLElement;
    constructor(container: HTMLElement, view?: PreviewView, renderer?: THREE.WebGLRenderer) {
        this.container = container;
        this.initial = view;
        if (view?.projection) Object.assign(this.camera, view.projection);
        this.ownsRenderer = !renderer;
        this.renderer = renderer || new THREE.WebGLRenderer({ antialias: true });
        this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.stopTheme = observeTheme(() => {
            this.scene.background = new THREE.Color(
                getComputedStyle(container).getPropertyValue('--editor-ground').trim() || '#fafafa',
            );
        });
        const canvas = this.renderer.domElement;
        canvas.setAttribute('aria-label', 'Xem trước trang sách 3D');
        canvas.setAttribute('role', 'img');
        canvas.tabIndex = 0;
        canvas.classList.add('outline-none');
        canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
        container.append(canvas);
        // OrbitControls caches the up-axis rotation during construction.
        this.camera.up.fromArray(view?.up || [0, 0, 1]);
        this.controls = new OrbitControls(this.camera, canvas);
        configureSceneOrbit(this.controls);
        this.scene.add(this.lighting.group);
        this.disposeEnv = attachStudioEnvironment(this.renderer, this.scene);
        canvas.addEventListener('pointerdown', this.pointerDown, true);
        canvas.addEventListener('pointermove', this.pointerMove, true);
        window.addEventListener('pointerup', this.pointerUp, true);
        window.addEventListener('pointercancel', this.pointerCancel, true);
        canvas.addEventListener('lostpointercapture', this.lostCapture);
        canvas.addEventListener('contextmenu', this.contextMenu);
        window.addEventListener('keydown', this.keyDown);
        window.addEventListener('keyup', this.keyUp);
        window.addEventListener('blur', this.blur);
        canvas.addEventListener('webglcontextlost', this.contextLost);
        this.observer = new ResizeObserver(this.resize);
        this.observer.observe(container);
        this.resize();
        this.resetView();
    }
    private draw(delta: number) {
        this.controls.update();
        this.runtime?.update(delta, this.camera);
        this.renderer.render(this.scene, this.camera);
    }
    private tick = (time: number) => {
        const delta = this.last ? Math.min(0.1, (time - this.last) / 1000) : 0;
        this.last = time;
        this.draw(delta);
    };
    private resize = () => {
        const width = this.container.clientWidth,
            height = this.container.clientHeight;
        if (!width || !height) return;
        this.renderer.setSize(width, height, false);
        const { left, top } = this.container.getBoundingClientRect();
        const target = { left, top, width, height };
        this.frameInsets ??= previewInsets(this.initial?.viewport, target);
        this.viewport = framePreviewViewport(this.camera, target, this.frameInsets);
        if (!this.active && this.runtime) this.draw(0);
    };
    private contextLost = (event: Event) => {
        event.preventDefault();
        this.container.dispatchEvent(
            new CustomEvent('preview-error', {
                detail: 'Đồ họa bị gián đoạn. Bấm Thử lại để tải lại bản xem trước.',
            }),
        );
    };
    private restoreNavigation() {
        this.controls.enabled = true;
        this.controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
        this.zoomDrag = null;
        this.renderer.domElement.style.cursor = this.spaceHeld ? 'all-scroll' : '';
    }
    private contextMenu = (event: MouseEvent) => {
        event.preventDefault();
    };
    private blocked() {
        for (const overlay of document.querySelectorAll(
            'dialog[open], [role=dialog], [role=alertdialog], [role=menu]',
        )) {
            if (!overlay.contains(this.renderer.domElement)) return true;
        }
        return false;
    }
    private tapSlop(event: PointerEvent) {
        return event.pointerType === 'touch' ? 12 : 4;
    }
    private capturePointer(pointerId: number) {
        try {
            this.renderer.domElement.setPointerCapture(pointerId);
        } catch {
            // Synthetic or already-released pointers cannot be captured.
        }
    }
    private keyDown = (event: KeyboardEvent) => {
        if (
            event.defaultPrevented ||
            event.code !== 'Space' ||
            event.target !== this.renderer.domElement ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            this.blocked()
        )
            return;
        event.preventDefault();
        this.spaceHeld = true;
        if (!this.down) this.renderer.domElement.style.cursor = 'all-scroll';
    };
    private keyUp = (event: KeyboardEvent) => {
        if (event.code !== 'Space') return;
        this.spaceHeld = false;
        if (!this.down) this.renderer.domElement.style.cursor = '';
    };
    private blur = () => {
        this.spaceHeld = false;
        const pointer = this.down;
        this.pointers.clear();
        // Let OrbitControls release its native gesture state as well.
        if (pointer)
            this.renderer.domElement.dispatchEvent(
                new PointerEvent('pointercancel', {
                    pointerId: pointer.id,
                    button: pointer.button,
                }),
            );
        else this.restoreNavigation();
    };
    private lostCapture = (event: PointerEvent) => {
        queueMicrotask(() => {
            if (
                this.down?.id === event.pointerId &&
                !this.renderer.domElement.hasPointerCapture(event.pointerId)
            )
                this.blur();
        });
    };
    private pointerDown = (event: PointerEvent) => {
        if (!this.down && this.blocked()) return;
        this.pointers.add(event.pointerId);
        if (this.down || this.pointers.size > 1) {
            if (this.down) this.down.tap = false;
            return;
        }
        const canvas = this.renderer.domElement;
        canvas.focus({ preventScroll: true });
        stopSceneOrbit(this.controls);
        const modified = event.shiftKey || event.ctrlKey || event.metaKey;
        this.down = {
            x: event.clientX,
            y: event.clientY,
            id: event.pointerId,
            button: event.button,
            moved: false,
            tap: event.button === 0 && !this.spaceHeld && !modified && !event.altKey,
        };
        if (event.button === 1) {
            const rect = canvas.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) {
                this.down = null;
                return;
            }
            this.zoomDrag = {
                id: event.pointerId,
                y: event.clientY,
                start: beginDolly(
                    this.camera,
                    this.controls.target,
                    new THREE.Vector2(
                        ((event.clientX - rect.left) / rect.width) * 2 - 1,
                        1 - ((event.clientY - rect.top) / rect.height) * 2,
                    ),
                ),
            };
            this.controls.enabled = false;
            canvas.style.cursor = 'ns-resize';
            this.capturePointer(event.pointerId);
            event.preventDefault();
            event.stopImmediatePropagation();
            return;
        }
        const pan = event.button === 2 ? !modified : this.spaceHeld;
        // Compensate OrbitControls' modifier inversion, as the editor does for left drag.
        this.controls.mouseButtons.LEFT = pan !== modified ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
        canvas.style.cursor = pan ? 'all-scroll' : 'move';
    };
    private pointerMove = (event: PointerEvent) => {
        if (
            this.down?.id === event.pointerId &&
            Math.hypot(event.clientX - this.down.x, event.clientY - this.down.y) >
                this.tapSlop(event)
        )
            this.down.moved = true;
        if (this.zoomDrag?.id !== event.pointerId) return;
        dragDolly(
            this.camera,
            this.controls.target,
            this.zoomDrag.start,
            event.clientY - this.zoomDrag.y,
            this.renderer.domElement.clientHeight,
            this.controls.minDistance,
            this.controls.maxDistance,
        );
        this.controls.update();
        event.preventDefault();
        event.stopImmediatePropagation();
    };
    private pointerCancel = (event: PointerEvent) => {
        this.pointers.delete(event.pointerId);
        const pointer = this.down;
        if (!pointer || pointer.id !== event.pointerId) return;
        this.down = null;
        this.restoreNavigation();
        if (this.renderer.domElement.hasPointerCapture(pointer.id))
            this.renderer.domElement.releasePointerCapture(pointer.id);
    };
    private pointerUp = (event: PointerEvent) => {
        this.pointers.delete(event.pointerId);
        const down = this.down;
        if (!down || down.id !== event.pointerId) return;
        const zooming = this.zoomDrag?.id === event.pointerId;
        this.down = null;
        this.restoreNavigation();
        if (zooming) {
            if (this.renderer.domElement.hasPointerCapture(event.pointerId))
                this.renderer.domElement.releasePointerCapture(event.pointerId);
            event.preventDefault();
            event.stopImmediatePropagation();
            return;
        }
        if (
            !this.active ||
            !this.interactive ||
            !this.runtime ||
            event.button !== 0 ||
            this.pointers.size > 0 ||
            this.blocked() ||
            !down.tap ||
            down.moved ||
            this.spaceHeld ||
            event.shiftKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            Math.hypot(event.clientX - down.x, event.clientY - down.y) > this.tapSlop(event)
        )
            return;
        const box = this.renderer.domElement.getBoundingClientRect();
        if (
            box.width <= 0 ||
            box.height <= 0 ||
            event.clientX < box.left ||
            event.clientX > box.right ||
            event.clientY < box.top ||
            event.clientY > box.bottom
        )
            return;
        const pointer = new THREE.Vector2(
            ((event.clientX - box.left) / box.width) * 2 - 1,
            (-(event.clientY - box.top) / box.height) * 2 + 1,
        );
        const ray = new THREE.Raycaster();
        ray.params.Line.threshold = 0.03;
        ray.params.Points.threshold = 0.03;
        ray.setFromCamera(pointer, this.camera);
        const picked = this.runtime.pickTap(ray.intersectObject(this.runtime.group, true));
        this.runtime.retryMedia(picked?.id);
        if (picked) this.runtime.tap(picked.id, picked.hit.uv);
    };
    setRuntime(runtime: PageRuntime | null, page?: ManifestPage) {
        if (this.runtime) this.scene.remove(this.runtime.group);
        this.runtime = runtime;
        this.active = false;
        this.renderer.setAnimationLoop(null);
        if (runtime) {
            this.scene.add(runtime.group);
            runtime.attachControls(
                this.renderer.domElement.parentElement || document.body,
                this.renderer.domElement,
            );
        }
        if (page) {
            this.aspect = page.aspect;
            this.lighting.setPreset(page.settings.lighting);
        }
        this.resetView();
        if (runtime) this.draw(0);
    }
    start({ startRuntime = true, interactive = true } = {}) {
        if (!this.runtime || this.active) return;
        this.interactive = interactive;
        this.active = true;
        this.last = 0;
        if (interactive) this.runtime.startControls();
        if (startRuntime) this.runtime.start();
        this.renderer.setAnimationLoop(this.tick);
    }
    getView(): PreviewView {
        return {
            viewport: this.viewport,
            projection: {
                fov: this.camera.fov,
                zoom: this.camera.zoom,
                near: this.camera.near,
                far: this.camera.far,
            },
            position: this.camera.position.toArray(),
            target: this.controls.target.toArray(),
            up: this.camera.up.toArray(),
            minDistance: this.controls.minDistance,
            maxDistance: this.controls.maxDistance,
        };
    }
    resetView() {
        stopSceneOrbit(this.controls);
        this.controls.minDistance = this.initial?.minDistance ?? 0.15;
        this.controls.maxDistance = this.initial?.maxDistance ?? 15;
        if (this.initial) {
            this.camera.up.fromArray(this.initial.up);
            this.camera.position.fromArray(this.initial.position);
            this.controls.target.fromArray(this.initial.target);
        } else {
            const distance =
                (Math.max(this.aspect, 1 / this.camera.aspect) /
                    (2 * Math.tan(THREE.MathUtils.degToRad(20)))) *
                1.25;
            this.camera.position.set(0, -0.25, distance);
            this.controls.target.set(0, 0, 0);
        }
        this.controls.update();
    }
    dispose() {
        this.stopTheme();
        this.active = false;
        this.renderer.setAnimationLoop(null);
        this.observer.disconnect();
        const canvas = this.renderer.domElement;
        canvas.removeEventListener('pointerdown', this.pointerDown, true);
        canvas.removeEventListener('pointermove', this.pointerMove, true);
        window.removeEventListener('pointerup', this.pointerUp, true);
        window.removeEventListener('pointercancel', this.pointerCancel, true);
        canvas.removeEventListener('lostpointercapture', this.lostCapture);
        canvas.removeEventListener('contextmenu', this.contextMenu);
        window.removeEventListener('keydown', this.keyDown);
        window.removeEventListener('keyup', this.keyUp);
        window.removeEventListener('blur', this.blur);
        this.pointers.clear();
        this.down = null;
        this.restoreNavigation();
        this.controls.dispose();
        canvas.removeEventListener('webglcontextlost', this.contextLost);
        this.runtime = null;
        this.lighting.group.traverse((o) => {
            if (o instanceof THREE.Light) o.dispose();
        });
        this.disposeEnv();
        if (this.ownsRenderer) {
            this.renderer.dispose();
            this.renderer.forceContextLoss();
        }
        canvas.remove();
        this.scene.clear();
    }
}
