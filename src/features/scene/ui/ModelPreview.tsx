import {
    Check,
    ChevronDown,
    Clapperboard,
    Focus,
    Minimize2,
    Pause,
    Play,
    SlidersHorizontal,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { type MutableRefObject, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { cn } from '@/shared/lib/cn';
import { attachStudioEnvironment } from '@/shared/scene/page-lighting';
import { observeTheme } from '@/shared/theme/observe-theme';
import { Feedback } from '@/shared/ui/Feedback';
import { FormSelect } from '@/shared/ui/FormSelect';
import { Button } from '@/shared/ui/primitives/button';
import { Field, FieldGroup, FieldLabel } from '@/shared/ui/primitives/field';
import { Input } from '@/shared/ui/primitives/input';
import {
    Popover,
    PopoverContent,
    PopoverDescription,
    PopoverHeader,
    PopoverTitle,
    PopoverTrigger,
} from '@/shared/ui/primitives/popover';
import { Slider } from '@/shared/ui/primitives/slider';
import { Spinner } from '@/shared/ui/primitives/spinner';
import { formatBytes } from '../../../shared/lib/format';
import { captureCanvasSquareThumbnail } from '../model/model-thumbnail';
import {
    applyPreviewPlacement,
    fitPreviewCamera,
    normalizePreviewModel,
    type PreviewPlacement,
    visibleModelBounds,
} from '../model/preview-fit';

const BACKGROUND_SWATCHES = [
    { color: '#ffffff', label: 'Trắng' },
    { color: '', label: 'Theo giao diện' },
    { color: '#e5e7eb', label: 'Xám nhạt' },
    { color: '#252525', label: 'Tối' },
] as const;

function disposeTree(root: THREE.Object3D) {
    const geometries = new Set<THREE.BufferGeometry>(),
        materials = new Set<THREE.Material>(),
        textures = new Set<THREE.Texture>();
    root.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.geometry) geometries.add(mesh.geometry);
        if (mesh.material)
            for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
                materials.add(material);
                for (const value of Object.values(material))
                    if (value instanceof THREE.Texture) textures.add(value);
            }
    });
    for (const texture of textures) {
        const source = texture.source?.data;
        if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) source.close();
        texture.dispose();
    }
    for (const material of materials) material.dispose();
    for (const geometry of geometries) geometry.dispose();
}
export type CapturedModelThumbnail = { dataUrl: string; source: 'auto' | 'manual' };
export type ModelPreviewOptions = {
    controlsTarget?: HTMLElement | null;
    toolsTarget?: HTMLElement | null;
    fileSize?: number;
    captureMode?: boolean;
    autoCapture?: boolean;
    compact?: boolean;
    onClose?: () => void;
    onReady?: () => void;
    onThumbnailCapture?: (capture: CapturedModelThumbnail) => void;
    captureActionRef?: MutableRefObject<(() => boolean) | null>;
};
export default function ModelPreview({
    url,
    controlsTarget,
    toolsTarget,
    fileSize,
    captureMode = false,
    autoCapture,
    compact = false,
    onClose,
    onReady,
    onThumbnailCapture,
    captureActionRef,
}: { url: string } & ModelPreviewOptions) {
    const reducedMotion = useReducedMotion();
    const reducedMotionRef = useRef(Boolean(reducedMotion));
    reducedMotionRef.current = Boolean(reducedMotion);
    const host = useRef<HTMLDivElement>(null),
        runtime = useRef<{
            reset: (smooth?: boolean) => void;
            place: (placement: PreviewPlacement) => void;
            play: (name: string) => void;
            pause: (paused: boolean) => void;
            scrub: (seconds: number) => void;
            time: () => number;
            background: (color: string) => void;
            capture: (source: 'auto' | 'manual') => boolean;
        } | null>(null);
    const [info, setInfo] = useState<{ triangles: number; clips: string[] } | null>(null),
        [error, setError] = useState<string | null>(null),
        [clip, setClip] = useState(''),
        [playing, setPlaying] = useState(false),
        [clipDuration, setClipDuration] = useState(0),
        [clipTime, setClipTime] = useState(0),
        [background, setBackground] = useState(compact ? '' : '#ffffff'),
        [flash, setFlash] = useState(false),
        [clipMenuOpen, setClipMenuOpen] = useState(false),
        [placement, setPlacement] = useState({ scale: '100', x: '0', y: '0', z: '0' });
    const backgroundRef = useRef(background);
    backgroundRef.current = background;
    const captureModeRef = useRef(captureMode);
    captureModeRef.current = captureMode;
    const canCaptureRef = useRef(Boolean(captureActionRef));
    canCaptureRef.current = Boolean(captureActionRef);
    const autoCaptureRef = useRef(autoCapture ?? captureMode);
    autoCaptureRef.current = autoCapture ?? captureMode;
    const onThumbnailCaptureRef = useRef(onThumbnailCapture);
    onThumbnailCaptureRef.current = onThumbnailCapture;
    const onReadyRef = useRef(onReady);
    onReadyRef.current = onReady;
    const validPlacement = useRef<PreviewPlacement>({ scale: 1, x: 0, y: 0, z: 0 });
    const flashTimer = useRef<number | null>(null);
    const triggerCaptureFlash = useCallback(() => {
        setFlash(true);
        if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
        flashTimer.current = window.setTimeout(() => setFlash(false), 180);
    }, []);
    useEffect(() => {
        if (!captureActionRef) return;
        captureActionRef.current = () => runtime.current?.capture('manual') ?? false;
        return () => {
            captureActionRef.current = null;
        };
    }, [captureActionRef]);
    useEffect(
        () => () => {
            if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
        },
        [],
    );
    useEffect(() => {
        if (!playing || !clip || clipDuration <= 0) return;
        const interval = window.setInterval(() => {
            if (runtime.current) setClipTime(runtime.current.time());
        }, 100);
        return () => window.clearInterval(interval);
    }, [playing, clip, clipDuration]);
    useEffect(() => {
        setInfo(null);
        setError(null);
        setClip('');
        setPlaying(false);
        setClipDuration(0);
        setClipTime(0);
        setClipMenuOpen(false);
        setPlacement({ scale: '100', x: '0', y: '0', z: '0' });
        validPlacement.current = { scale: 1, x: 0, y: 0, z: 0 };
        const element = host.current;
        if (!element) return;
        const controller = new AbortController();
        let disposed = false;
        let startTimer: number | null = null;
        let cleanupScene: (() => void) | null = null;
        // Start downloading immediately while compact FLIP expansion runs smoothly before WebGL init.
        const bufferPromise = fetch(url, {
            signal: controller.signal,
            credentials: 'omit',
        }).then(async (response) => {
            if (!response.ok) throw new Error('Không tải được mô hình. Hãy thử mở lại.');
            return response.arrayBuffer();
        });
        void bufferPromise.catch(() => undefined);
        const startScene = () => {
            if (disposed) return;
            let renderer: THREE.WebGLRenderer;
            try {
                renderer = new THREE.WebGLRenderer({
                    antialias: true,
                    alpha: true,
                    preserveDrawingBuffer: captureModeRef.current || canCaptureRef.current,
                });
            } catch {
                setError('Không mở được trình xem 3D. Hãy bật tăng tốc đồ họa trong trình duyệt.');
                return;
            }
            renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
            renderer.outputColorSpace = THREE.SRGBColorSpace;
            element.append(renderer.domElement);
            const scene = new THREE.Scene(),
                camera = new THREE.PerspectiveCamera(38, 1, 0.01, 100);
            const orbit = new OrbitControls(camera, renderer.domElement);
            orbit.enableDamping = true;
            orbit.enableZoom = true;
            orbit.enablePan = true;
            orbit.autoRotate = compact;
            orbit.autoRotateSpeed = 1.8;
            orbit.minDistance = 0.25;
            orbit.maxDistance = 12;
            let cameraGoal: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
            let targetBgColor: THREE.Color | null = null;
            orbit.addEventListener('start', () => {
                cameraGoal = null;
                if (compact) orbit.autoRotate = false;
            });
            scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 1.9));
            const light = new THREE.DirectionalLight(0xffffff, 2.5);
            light.position.set(3, 5, 4);
            scene.add(light);
            const disposeEnv = attachStudioEnvironment(renderer, scene);
            const grid = new THREE.GridHelper(8, 32, 0xb5b5b5, 0xdedede);
            grid.position.y = -0.01;
            grid.visible = !compact;
            scene.add(grid);
            const draco = new DRACOLoader().setDecoderPath('/vendor/draco-0.161.0/');
            const loader = new GLTFLoader().setDRACOLoader(draco),
                clock = new THREE.Clock();
            let root: THREE.Object3D | null = null,
                mixer: THREE.AnimationMixer | null = null;
            let framed: THREE.Group | null = null,
                lastFit = 0,
                autoCaptured = false;
            const resolveBackgroundColor = () =>
                backgroundRef.current ||
                getComputedStyle(element).getPropertyValue('--editor-ground').trim() ||
                '#ffffff';
            scene.background = new THREE.Color(resolveBackgroundColor());
            camera.position.set(2.6, 1.7, 2.6);
            orbit.target.set(0, 0.5, 0);
            orbit.update();
            function reset(preserve = false, smooth = false) {
                if (!framed) return;
                const direction = preserve
                    ? camera.position.clone().sub(orbit.target)
                    : new THREE.Vector3(1, 0.65, 1);
                const zoomRatio = preserve && lastFit ? direction.length() / lastFit : 1;
                const prevPos = camera.position.clone();
                const prevTarget = orbit.target.clone();
                // Drain pending orbit motion before applying a new frame.
                orbit.enableDamping = false;
                orbit.update();
                orbit.enableDamping = true;
                const view = fitPreviewCamera(visibleModelBounds(framed), camera, direction);
                const goalTarget = view.target.clone();
                const goalPos = camera.position
                    .clone()
                    .sub(goalTarget)
                    .multiplyScalar(zoomRatio)
                    .add(goalTarget);
                orbit.minDistance = view.radius * 0.05;
                orbit.maxDistance = Math.max(view.distance * 15, view.radius * 40);
                camera.far = Math.max(camera.far, orbit.maxDistance + view.radius * 2);
                camera.updateProjectionMatrix();
                lastFit = view.distance;
                if (smooth && !reducedMotionRef.current) {
                    camera.position.copy(prevPos);
                    orbit.target.copy(prevTarget);
                    camera.lookAt(prevTarget);
                    cameraGoal = { pos: goalPos, target: goalTarget };
                } else {
                    cameraGoal = null;
                    orbit.target.copy(goalTarget);
                    camera.position.copy(goalPos);
                    orbit.update();
                }
            }
            const hostSize = () => ({
                width: element.clientWidth || element.getBoundingClientRect().width,
                height: element.clientHeight || element.getBoundingClientRect().height,
            });
            const resize = new ResizeObserver(() => {
                const { width, height } = hostSize();
                if (width <= 0 || height <= 0) return;
                renderer.setSize(width, height, false);
                camera.aspect = width / height;
                camera.updateProjectionMatrix();
                reset(true);
            });
            resize.observe(element);
            const contextLost = (event: Event) => {
                event.preventDefault();
                setError('Trình xem 3D bị gián đoạn. Đóng phần xem trước rồi mở lại.');
            };
            renderer.domElement.addEventListener('webglcontextlost', contextLost);
            renderer.setAnimationLoop(() => {
                if (disposed) return;
                const delta = Math.min(clock.getDelta(), 0.1);
                mixer?.update(delta);
                if (targetBgColor && scene.background instanceof THREE.Color) {
                    const factor = 1 - Math.exp(-delta * 16);
                    scene.background.lerp(targetBgColor, factor);
                    if (
                        Math.abs(scene.background.r - targetBgColor.r) < 0.002 &&
                        Math.abs(scene.background.g - targetBgColor.g) < 0.002 &&
                        Math.abs(scene.background.b - targetBgColor.b) < 0.002
                    ) {
                        scene.background.copy(targetBgColor);
                        targetBgColor = null;
                    }
                }
                if (cameraGoal) {
                    const factor = 1 - Math.exp(-delta * 12);
                    camera.position.lerp(cameraGoal.pos, factor);
                    orbit.target.lerp(cameraGoal.target, factor);
                    if (
                        camera.position.distanceToSquared(cameraGoal.pos) < 1e-5 &&
                        orbit.target.distanceToSquared(cameraGoal.target) < 1e-5
                    ) {
                        camera.position.copy(cameraGoal.pos);
                        orbit.target.copy(cameraGoal.target);
                        cameraGoal = null;
                    }
                }
                orbit.update();
                renderer.render(scene, camera);
                if (
                    captureModeRef.current &&
                    autoCaptureRef.current &&
                    !autoCaptured &&
                    framed &&
                    renderer.domElement.width > 0 &&
                    renderer.domElement.height > 0
                ) {
                    autoCaptured = true;
                    try {
                        runtime.current?.capture('auto');
                    } catch {
                        /* Automatic capture falls back gracefully to manual capture or worker rendering. */
                    }
                }
            });
            void (async () => {
                try {
                    // Fetch is abortable; parsing may finish after unmount and must still release its resources.
                    const buffer = await bufferPromise;
                    if (disposed) return;
                    const model = await loader.parseAsync(
                        buffer,
                        new URL('.', url.startsWith('blob:') ? window.location.href : url).href,
                    );
                    if (disposed) {
                        disposeTree(model.scene);
                        return;
                    }
                    root = model.scene;
                    framed = normalizePreviewModel(root);
                    const restPose: Array<{
                        node: THREE.Object3D;
                        position: THREE.Vector3;
                        quaternion: THREE.Quaternion;
                        scale: THREE.Vector3;
                        morphTargetInfluences?: number[];
                    }> = [];
                    root.traverse((node) => {
                        const mesh = node as THREE.Mesh;
                        restPose.push({
                            node,
                            position: node.position.clone(),
                            quaternion: node.quaternion.clone(),
                            scale: node.scale.clone(),
                            ...(Array.isArray(mesh.morphTargetInfluences)
                                ? { morphTargetInfluences: [...mesh.morphTargetInfluences] }
                                : {}),
                        });
                    });
                    const restoreRestPose = () => {
                        for (const saved of restPose) {
                            saved.node.position.copy(saved.position);
                            saved.node.quaternion.copy(saved.quaternion);
                            saved.node.scale.copy(saved.scale);
                            if (saved.morphTargetInfluences) {
                                const mesh = saved.node as THREE.Mesh;
                                if (Array.isArray(mesh.morphTargetInfluences)) {
                                    for (let i = 0; i < saved.morphTargetInfluences.length; i++) {
                                        mesh.morphTargetInfluences[i] =
                                            saved.morphTargetInfluences[i];
                                    }
                                }
                            }
                        }
                        root?.updateMatrixWorld(true);
                    };
                    scene.add(framed);
                    const { width, height } = hostSize();
                    camera.aspect = Math.max(width, 1) / Math.max(height, 1);
                    reset();
                    let triangles = 0;
                    root.traverse((node) => {
                        const mesh = node as THREE.Mesh;
                        if (mesh.isMesh && mesh.geometry?.getAttribute('position'))
                            triangles +=
                                ((mesh.geometry.index?.count ??
                                    mesh.geometry.getAttribute('position').count) /
                                    3) *
                                (mesh instanceof THREE.InstancedMesh ? mesh.count : 1);
                    });
                    mixer = new THREE.AnimationMixer(root);
                    const base = { scale: framed.scale.x, position: framed.position.clone() };
                    let action: THREE.AnimationAction | null = null;
                    runtime.current = {
                        reset: (smooth = false) => reset(false, smooth),
                        place(placement) {
                            if (framed) applyPreviewPlacement(framed, base, placement);
                        },
                        pause(paused) {
                            if (action) {
                                action.paused = paused;
                                if (paused) {
                                    const duration = action.getClip().duration;
                                    setClipTime(duration > 0 ? action.time % duration : 0);
                                }
                            }
                        },
                        scrub(seconds) {
                            if (!action || !mixer) return;
                            const duration = action.getClip().duration;
                            const clamped = Math.max(0, Math.min(seconds, duration));
                            action.enabled = true;
                            action.play();
                            action.paused = true;
                            action.time = clamped;
                            mixer.update(0);
                            setClipTime(clamped);
                        },
                        time() {
                            if (!action) return 0;
                            const duration = action.getClip().duration;
                            return duration > 0 ? action.time % duration : 0;
                        },
                        background(color) {
                            const resolved =
                                color ||
                                getComputedStyle(element)
                                    .getPropertyValue('--editor-ground')
                                    .trim() ||
                                '#ffffff';
                            const next = new THREE.Color(resolved);
                            if (
                                reducedMotionRef.current ||
                                !(scene.background instanceof THREE.Color)
                            ) {
                                targetBgColor = null;
                                scene.background = next;
                            } else {
                                targetBgColor = next;
                            }
                        },
                        play(name) {
                            const animation = model.animations.find((item) => item.name === name);
                            const nextAction =
                                animation && mixer ? mixer.clipAction(animation) : null;
                            const prevAction = action;
                            if (!nextAction) {
                                mixer?.stopAllAction();
                                action = null;
                                restoreRestPose();
                            } else if (
                                prevAction &&
                                prevAction !== nextAction &&
                                !reducedMotionRef.current
                            ) {
                                nextAction.reset();
                                nextAction.enabled = true;
                                nextAction.paused = false;
                                nextAction.setEffectiveWeight(1);
                                nextAction.play();
                                prevAction.crossFadeTo(nextAction, 0.22, false);
                                action = nextAction;
                            } else {
                                mixer?.stopAllAction();
                                nextAction.reset();
                                nextAction.paused = false;
                                nextAction.play();
                                action = nextAction;
                            }
                            mixer?.update(0);
                            setClipDuration(animation?.duration ?? 0);
                            setClipTime(0);
                            if (!compact) reset();
                        },
                        capture(source) {
                            if (!framed || disposed) return false;
                            const cleanBg = resolveBackgroundColor();
                            const dataUrl = captureCanvasSquareThumbnail(
                                renderer.domElement,
                                () => {
                                    const previousBackground = scene.background;
                                    const wasGridVisible = grid.visible;
                                    grid.visible = false;
                                    scene.background = new THREE.Color(cleanBg);
                                    orbit.update();
                                    renderer.render(scene, camera);
                                    return () => {
                                        grid.visible = wasGridVisible;
                                        scene.background = previousBackground;
                                        renderer.render(scene, camera);
                                    };
                                },
                                cleanBg,
                            );
                            onThumbnailCaptureRef.current?.({ dataUrl, source });
                            if (source === 'manual') triggerCaptureFlash();
                            return true;
                        },
                    };
                    const clips = model.animations.map((item) => item.name).filter(Boolean);
                    setInfo({
                        triangles: Math.floor(triangles),
                        clips,
                    });
                    onReadyRef.current?.();
                } catch (cause) {
                    if (!disposed && !controller.signal.aborted)
                        setError(
                            cause instanceof Error
                                ? cause.message
                                : 'Không xem trước được mô hình. Hãy thử tệp GLB khác.',
                        );
                }
            })();
            const stopTheme = observeTheme(() => {
                const colors = getComputedStyle(element);
                const replacement = new THREE.GridHelper(
                    8,
                    32,
                    colors.getPropertyValue('--editor-grid-strong').trim(),
                    colors.getPropertyValue('--editor-grid').trim(),
                );
                grid.geometry.dispose();
                grid.geometry = replacement.geometry;
                (replacement.material as THREE.Material).dispose();
                runtime.current?.background(backgroundRef.current);
            });
            cleanupScene = () => {
                stopTheme();
                runtime.current = null;
                resize.disconnect();
                renderer.setAnimationLoop(null);
                renderer.domElement.removeEventListener('webglcontextlost', contextLost);
                orbit.dispose();
                mixer?.stopAllAction();
                if (root) {
                    mixer?.uncacheRoot(root);
                    disposeTree(root);
                }
                grid.geometry.dispose();
                (grid.material as THREE.Material).dispose();
                draco.dispose();
                disposeEnv();
                renderer.dispose();
                renderer.forceContextLoss();
                renderer.domElement.remove();
            };
        };
        if (compact && !reducedMotionRef.current) {
            startTimer = window.setTimeout(startScene, 220);
        } else {
            startScene();
        }
        return () => {
            disposed = true;
            controller.abort();
            if (startTimer !== null) window.clearTimeout(startTimer);
            cleanupScene?.();
        };
    }, [url, triggerCaptureFlash, compact]);
    useEffect(() => {
        if (info) runtime.current?.background(background);
    }, [background, info]);
    function editPlacement(field: 'scale' | 'x' | 'y' | 'z', value: string) {
        const next = { ...placement, [field]: value };
        setPlacement(next);
        const parsed = {
            scale: Number(next.scale) / 100,
            x: Number(next.x),
            y: Number(next.y),
            z: Number(next.z),
        };
        if (
            Object.values(next).some((v) => v.trim() === '') ||
            !Object.values(parsed).every(Number.isFinite) ||
            parsed.scale < 0.01 ||
            parsed.scale > 10
        )
            return;
        validPlacement.current = parsed;
        runtime.current?.place(parsed);
    }
    function restorePlacement() {
        setPlacement({ scale: '100', x: '0', y: '0', z: '0' });
        validPlacement.current = { scale: 1, x: 0, y: 0, z: 0 };
        runtime.current?.place(validPlacement.current);
        runtime.current?.reset();
    }
    const placementControls = (
        <Popover>
            <PopoverTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Kích thước và vị trí mô hình"
                    title="Kích thước và vị trí"
                    disabled={!info}
                >
                    <SlidersHorizontal />
                </Button>
            </PopoverTrigger>
            <PopoverContent
                side={toolsTarget ? 'bottom' : 'top'}
                align="end"
                sideOffset={toolsTarget ? 8 : 12}
                className="w-80 gap-4 p-4"
                aria-label="Điều chỉnh mô hình"
                onEscapeKeyDown={(event) => event.stopPropagation()}
            >
                <PopoverHeader>
                    <PopoverTitle>Kích thước và vị trí</PopoverTitle>
                    <PopoverDescription>
                        Thu phóng và dịch chuyển mô hình trong khung xem.
                    </PopoverDescription>
                </PopoverHeader>
                <FieldGroup className="gap-3 [&_[data-slot=field-label]]:m-0 [&_[data-slot=input]]:m-0 [&_[data-slot=input]]:min-h-10">
                    <Field>
                        <FieldLabel htmlFor="preview-scale">Thu phóng (%)</FieldLabel>
                        <Input
                            id="preview-scale"
                            type="number"
                            min={1}
                            max={1000}
                            step={10}
                            value={placement.scale}
                            onChange={(e) => editPlacement('scale', e.currentTarget.value)}
                            onBlur={() =>
                                setPlacement((current) => ({
                                    ...current,
                                    scale: String(validPlacement.current.scale * 100),
                                }))
                            }
                        />
                    </Field>
                    <div className="grid grid-cols-3 gap-3">
                        {(['x', 'y', 'z'] as const).map((axis) => (
                            <Field key={axis}>
                                <FieldLabel htmlFor={`preview-position-${axis}`}>
                                    Vị trí {axis.toUpperCase()}
                                </FieldLabel>
                                <Input
                                    id={`preview-position-${axis}`}
                                    type="number"
                                    step={0.1}
                                    value={placement[axis]}
                                    onChange={(e) => editPlacement(axis, e.currentTarget.value)}
                                    onBlur={() =>
                                        setPlacement((current) => ({
                                            ...current,
                                            [axis]: String(validPlacement.current[axis]),
                                        }))
                                    }
                                />
                            </Field>
                        ))}
                    </div>
                </FieldGroup>
                <Button variant="secondary" size="sm" onClick={restorePlacement}>
                    Tự căn giữa và vừa khung
                </Button>
            </PopoverContent>
        </Popover>
    );
    const animationControls = (
        <fieldset className="flex min-w-0 flex-wrap items-center gap-2">
            <legend className={controlsTarget ? 'mb-2 font-semibold text-sm' : 'sr-only'}>
                Animation
            </legend>
            {info?.clips.length ? (
                <>
                    <div className="flex min-w-0 items-center gap-2">
                        <FormSelect
                            className="m-0 w-36 sm:w-44"
                            aria-label="Xem thử animation"
                            value={clip}
                            onValueChange={(value) => {
                                setClip(value);
                                setPlaying(Boolean(value));
                                runtime.current?.play(value);
                            }}
                            options={[
                                { value: '', label: 'Không hoạt ảnh' },
                                ...info.clips.map((name) => ({ value: name, label: name })),
                            ]}
                        />
                        <Button
                            variant="secondary"
                            size="icon"
                            className="size-[var(--control-height)]"
                            disabled={!clip}
                            aria-label={playing ? 'Tạm dừng animation' : 'Phát animation'}
                            onClick={() => {
                                runtime.current?.pause(playing);
                                setPlaying(!playing);
                            }}
                        >
                            {playing ? <Pause /> : <Play />}
                        </Button>
                    </div>
                    {captureMode && clip && clipDuration > 0 && (
                        <div className="flex items-center gap-2">
                            <Slider
                                className="min-h-8 w-24 sm:w-28"
                                min={0}
                                max={clipDuration}
                                step={Math.max(clipDuration / 100, 0.01)}
                                value={[clipTime]}
                                aria-label="Tua khung hình animation"
                                onValueChange={([nextTime]) => {
                                    if (nextTime === undefined) return;
                                    setPlaying(false);
                                    runtime.current?.scrub(nextTime);
                                }}
                            />
                            <span className="text-muted-foreground text-xs tabular-nums">
                                {clipTime.toFixed(1)}s/{clipDuration.toFixed(1)}s
                            </span>
                        </div>
                    )}
                </>
            ) : (
                <p className="text-muted-foreground text-xs">
                    {info
                        ? 'Mô hình này không có animation.'
                        : 'Animation sẽ hiển thị sau khi đọc mô hình.'}
                </p>
            )}
        </fieldset>
    );
    const backgroundControls = (
        <fieldset className="m-0 mr-1 flex items-center gap-1.5 border-0 p-0">
            <legend className="sr-only">Màu nền trình xem 3D</legend>
            {BACKGROUND_SWATCHES.map(({ color, label }) => {
                const selected = background === color;
                return (
                    <button
                        key={color}
                        type="button"
                        disabled={!info}
                        aria-label={`Màu nền: ${label}`}
                        title={`Màu nền: ${label}`}
                        aria-pressed={selected}
                        onClick={() => setBackground(color)}
                        className={cn(
                            'relative size-5 shrink-0 cursor-pointer rounded-full border border-border shadow-2xs outline-none after:absolute after:-inset-1.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50 motion-safe:transition-[transform,box-shadow]',
                            selected
                                ? 'ring-2 ring-primary ring-offset-2 ring-offset-surface'
                                : 'hover:not-disabled:scale-110',
                        )}
                        style={{ backgroundColor: color || 'var(--editor-ground)' }}
                    />
                );
            })}
        </fieldset>
    );
    const toolControls = (
        <>
            {backgroundControls}
            {placementControls}
            <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Vừa khung mô hình"
                title="Vừa khung mô hình"
                disabled={!info}
                onClick={() => runtime.current?.reset(true)}
            >
                <Focus />
            </Button>
        </>
    );
    return (
        <div className="@container flex h-full min-h-0 flex-col">
            <div
                ref={host}
                className={cn(
                    'relative min-h-0 flex-1 [container-type:size] [&_canvas]:absolute [&_canvas]:inset-0 [&_canvas]:size-full',
                    compact && '[&_canvas]:transition-opacity [&_canvas]:duration-200',
                    compact && (!info || error) && '[&_canvas]:opacity-0',
                )}
                role="img"
                aria-label="Xem trước mô hình 3D"
            >
                {compact && !info && !error && (
                    <motion.div
                        role="status"
                        initial={reducedMotion ? false : { opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{
                            duration: 0.22,
                            delay: reducedMotion ? 0 : 0.35,
                            ease: [0.22, 1, 0.36, 1],
                        }}
                        className="pointer-events-none absolute inset-0 z-10 grid place-items-center"
                    >
                        <span className="grid size-9 place-items-center rounded-full bg-surface/85 shadow-xs backdrop-blur-sm">
                            <Spinner className="size-4 text-muted-foreground" aria-hidden="true" />
                        </span>
                    </motion.div>
                )}
                {compact && error && (
                    <div className="absolute inset-0 z-10 grid place-items-center bg-surface/90 p-3 text-center text-muted-foreground text-xs">
                        Chưa đọc được mô hình 3D.
                    </div>
                )}
                {compact && (
                    <motion.div
                        initial={reducedMotion ? false : { opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
                        className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1 rounded-full bg-surface/85 py-1 pr-1 pl-2 shadow-xs backdrop-blur-sm"
                    >
                        <fieldset className="m-0 flex items-center gap-1.5 border-0 p-0">
                            <legend className="sr-only">Màu nền trình xem 3D</legend>
                            {BACKGROUND_SWATCHES.map(({ color, label }) => {
                                const selected = background === color;
                                return (
                                    <button
                                        key={color}
                                        type="button"
                                        disabled={!info}
                                        aria-label={`Màu nền: ${label}`}
                                        title={`Màu nền: ${label}`}
                                        aria-pressed={selected}
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            setBackground(color);
                                        }}
                                        className={cn(
                                            'relative size-4 shrink-0 cursor-pointer rounded-full outline-none after:absolute after:-inset-1.5 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 motion-safe:transition-[transform,box-shadow]',
                                            selected
                                                ? 'ring-[1.5px] ring-primary ring-offset-1 ring-offset-surface'
                                                : 'ring-1 ring-foreground/15 ring-inset hover:not-disabled:scale-110',
                                        )}
                                        style={{
                                            backgroundColor: color || 'var(--editor-ground)',
                                        }}
                                    />
                                );
                            })}
                        </fieldset>
                        <div className="flex items-center">
                            <button
                                type="button"
                                disabled={!info}
                                aria-label="Vừa khung mô hình"
                                title="Căn lại góc nhìn"
                                onClick={(event) => {
                                    event.stopPropagation();
                                    runtime.current?.reset(true);
                                }}
                                className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                            >
                                <Focus className="size-4" aria-hidden="true" />
                            </button>
                            {onClose && (
                                <button
                                    type="button"
                                    aria-label="Thu gọn xem 3D"
                                    title="Thu gọn (Esc)"
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        onClose();
                                    }}
                                    className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                >
                                    <Minimize2 className="size-4" aria-hidden="true" />
                                </button>
                            )}
                        </div>
                    </motion.div>
                )}
                {compact && info && !error && (
                    <motion.span
                        initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
                        className={cn(
                            'pointer-events-none absolute bottom-2.5 left-2.5 z-10 rounded-full bg-surface/80 px-2.5 py-1 text-[11px] text-muted-foreground shadow-2xs backdrop-blur-sm',
                            info.clips.length > 0 && '@max-[420px]:hidden',
                        )}
                    >
                        Kéo để xoay · Cuộn để thu phóng
                    </motion.span>
                )}
                {compact && info && !error && info.clips.length > 0 && (
                    <motion.div
                        initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
                        className="absolute right-2.5 bottom-2.5 z-20 flex max-w-[calc(100%-20px)] items-center gap-0.5 rounded-full bg-surface/85 p-1 shadow-xs backdrop-blur-sm"
                    >
                        <Popover open={clipMenuOpen} onOpenChange={setClipMenuOpen}>
                            <PopoverTrigger asChild>
                                <button
                                    type="button"
                                    aria-label="Chọn hoạt ảnh"
                                    title="Chọn hoạt ảnh"
                                    onClick={(event) => event.stopPropagation()}
                                    className="flex h-6 min-w-0 max-w-40 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] text-foreground transition-colors hover:bg-muted"
                                >
                                    <Clapperboard
                                        className="size-3 shrink-0 text-muted-foreground"
                                        aria-hidden="true"
                                    />
                                    <span
                                        className={cn('truncate', !clip && 'text-muted-foreground')}
                                    >
                                        {clip || 'Không hoạt ảnh'}
                                    </span>
                                    <ChevronDown
                                        className={cn(
                                            'size-3 shrink-0 text-muted-foreground transition-transform duration-150',
                                            clipMenuOpen && 'rotate-180',
                                        )}
                                        aria-hidden="true"
                                    />
                                </button>
                            </PopoverTrigger>
                            <PopoverContent
                                side="top"
                                align="end"
                                sideOffset={8}
                                data-model-preview-portal="true"
                                className="w-52 gap-0 p-1"
                                aria-label="Danh sách hoạt ảnh"
                                onClick={(event) => event.stopPropagation()}
                                onEscapeKeyDown={(event) => event.stopPropagation()}
                            >
                                <div className="flex max-h-52 flex-col gap-0.5 overflow-y-auto">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setClip('');
                                            setPlaying(false);
                                            runtime.current?.play('');
                                            setClipMenuOpen(false);
                                        }}
                                        className={cn(
                                            'flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors',
                                            clip === ''
                                                ? 'bg-muted font-medium text-foreground'
                                                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                                        )}
                                    >
                                        <span className="truncate">Không hoạt ảnh</span>
                                        {clip === '' && (
                                            <Check
                                                className="size-3.5 shrink-0 text-foreground"
                                                aria-hidden="true"
                                            />
                                        )}
                                    </button>
                                    {info.clips.map((name) => {
                                        const active = name === clip;
                                        return (
                                            <button
                                                key={name}
                                                type="button"
                                                onClick={() => {
                                                    setClip(name);
                                                    setPlaying(true);
                                                    runtime.current?.play(name);
                                                    setClipMenuOpen(false);
                                                }}
                                                className={cn(
                                                    'flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors',
                                                    active
                                                        ? 'bg-muted font-medium text-foreground'
                                                        : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                                                )}
                                            >
                                                <span className="truncate">{name}</span>
                                                {active && (
                                                    <Check
                                                        className="size-3.5 shrink-0 text-foreground"
                                                        aria-hidden="true"
                                                    />
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            </PopoverContent>
                        </Popover>
                        <button
                            type="button"
                            disabled={!clip}
                            aria-label={playing ? 'Tạm dừng hoạt ảnh' : 'Phát hoạt ảnh'}
                            title={playing ? 'Tạm dừng hoạt ảnh' : 'Phát hoạt ảnh'}
                            onClick={(event) => {
                                event.stopPropagation();
                                if (!clip) return;
                                runtime.current?.pause(playing);
                                setPlaying(!playing);
                            }}
                            className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                        >
                            {playing ? (
                                <Pause className="size-3 fill-current" aria-hidden="true" />
                            ) : (
                                <Play className="size-3 fill-current" aria-hidden="true" />
                            )}
                        </button>
                    </motion.div>
                )}
                {captureMode && info && !error && (
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 z-10 grid place-items-center"
                    >
                        <div
                            className={cn(
                                'relative aspect-square h-[min(100cqw,100cqh)] w-[min(100cqw,100cqh)] p-3 motion-safe:transition-colors motion-safe:duration-150',
                                flash && 'bg-white/30',
                            )}
                        >
                            {(() => {
                                const lightBg =
                                    background === '#ffffff' || background === '#e5e7eb';
                                const darkBg = background === '#252525';
                                const frameClass = lightBg
                                    ? 'border-neutral-900/25'
                                    : darkBg
                                      ? 'border-white/30'
                                      : 'border-foreground/20';
                                const cornerClass = lightBg
                                    ? 'border-neutral-900/80'
                                    : darkBg
                                      ? 'border-white/85'
                                      : 'border-primary/80';
                                const labelClass = lightBg
                                    ? 'bg-white/90 text-neutral-700 ring-1 ring-neutral-900/10'
                                    : darkBg
                                      ? 'bg-neutral-900/85 text-white/90 ring-1 ring-white/15'
                                      : 'bg-surface/85 text-muted-foreground';
                                return (
                                    <div
                                        className={cn(
                                            'relative size-full rounded-sm border border-dashed',
                                            frameClass,
                                        )}
                                    >
                                        <span
                                            className={cn(
                                                'absolute -top-0.5 -left-0.5 size-3.5 rounded-tl-xs border-t-2 border-l-2',
                                                cornerClass,
                                            )}
                                        />
                                        <span
                                            className={cn(
                                                'absolute -top-0.5 -right-0.5 size-3.5 rounded-tr-xs border-t-2 border-r-2',
                                                cornerClass,
                                            )}
                                        />
                                        <span
                                            className={cn(
                                                'absolute -bottom-0.5 -left-0.5 size-3.5 rounded-bl-xs border-b-2 border-l-2',
                                                cornerClass,
                                            )}
                                        />
                                        <span
                                            className={cn(
                                                'absolute -right-0.5 -bottom-0.5 size-3.5 rounded-br-xs border-r-2 border-b-2',
                                                cornerClass,
                                            )}
                                        />
                                        <span
                                            className={cn(
                                                'absolute top-2 left-2 rounded px-1.5 py-0.5 font-medium text-[10px] shadow-xs backdrop-blur-xs',
                                                labelClass,
                                            )}
                                        >
                                            Khung ảnh bìa 1:1
                                        </span>
                                    </div>
                                );
                            })()}
                        </div>
                    </div>
                )}
            </div>
            {!compact && (
                <div
                    className={cn(
                        'flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-border border-t bg-surface px-4 py-2',
                        toolsTarget && 'min-h-16',
                    )}
                >
                    <div className="flex min-w-0 flex-wrap items-center gap-3">
                        {fileSize !== undefined && (
                            <div className="flex shrink-0 flex-col gap-0.5 text-xs">
                                <span className="font-medium">Dung lượng</span>
                                <span className="text-muted-foreground tabular-nums">
                                    {formatBytes(fileSize)}
                                </span>
                            </div>
                        )}
                        {error ? (
                            <div className="flex items-center gap-2">
                                <Feedback error={error} errorMode="toast" />
                                <span className="text-muted-foreground text-sm">
                                    Chưa đọc được mô hình.
                                </span>
                            </div>
                        ) : !info ? (
                            <span
                                role="status"
                                className="flex items-center gap-2 text-muted-foreground text-sm"
                            >
                                <Spinner />
                                Đang đọc mô hình…
                            </span>
                        ) : (
                            <>
                                <div className="flex shrink-0 flex-col gap-0.5 text-xs">
                                    <span className="font-medium">Hình học</span>
                                    <span className="text-muted-foreground tabular-nums">
                                        {info.triangles.toLocaleString('vi-VN')} tam giác
                                    </span>
                                </div>
                                {!controlsTarget && info.clips.length > 0 && animationControls}
                            </>
                        )}
                    </div>
                    {!toolsTarget ? (
                        <div className="ml-auto flex shrink-0 items-center gap-1.5">
                            <span
                                className={cn(
                                    'mr-1 hidden text-muted-foreground text-xs',
                                    info?.clips.length
                                        ? '@min-[1040px]:inline'
                                        : '@min-[640px]:inline',
                                )}
                            >
                                Kéo để xoay · Cuộn để thu phóng
                            </span>
                            {toolControls}
                        </div>
                    ) : (
                        <span
                            className={cn(
                                'ml-auto hidden shrink-0 text-muted-foreground text-xs',
                                info?.clips.length
                                    ? clip
                                        ? '@min-[860px]:inline'
                                        : '@min-[680px]:inline'
                                    : '@min-[440px]:inline',
                            )}
                        >
                            Kéo để xoay · Cuộn để thu phóng
                        </span>
                    )}
                </div>
            )}
            {!compact && controlsTarget && createPortal(animationControls, controlsTarget)}
            {!compact && toolsTarget && createPortal(toolControls, toolsTarget)}
        </div>
    );
}
