import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { type ManifestAsset, MODEL_MAX_DOWNLOAD_BYTES } from '../contracts/asset.schema';
import type { ManifestPage } from '../contracts/manifest.schema';
import type { Action, SceneObject } from '../contracts/scene.schema';
import { createAudioCard, observeAudio } from '../scene/audio-card';
import { facesCamera } from '../scene/audio-kind';
import { createBillboard } from '../scene/billboard';
import { pageImageSize } from '../scene/page-image-fit';
import { createTextVisual } from '../scene/text-renderer';
import type { AssetCache } from './asset-cache';
import { fetchBytes } from './fetchBytes';
import {
    InteractionCancelledError,
    InteractionRunner,
    type InteractionStepEvent,
    sleep,
    type WorkflowEnvironment,
} from './InteractionRunner';
import type { MediaElementPool } from './MediaElementPool';
import { ModelControlAnimations } from './ModelControlAnimations';
import { ModelControls } from './ModelControls';
import type { ReaderNoticeOptions } from './reader-feedback';
import { askWorkflowQuestion } from './WorkflowPrompt';

type Hooks = WorkflowEnvironment & {
    step?: (event: InteractionStepEvent) => void;
    tap?: (id: string) => void;
    notice: (message: string, options?: ReaderNoticeOptions) => void;
    link: (url: string) => void;
    log: (message: string) => void;
};
type Node = {
    spec: SceneObject;
    root: THREE.Group;
    billboard: ReturnType<typeof createBillboard>;
    mixer?: THREE.AnimationMixer;
    clips?: THREE.AnimationClip[];
    video?: HTMLVideoElement;
    audio?: HTMLAudioElement;
    audioCard?: ReturnType<typeof createAudioCard>;
    releaseAudio?: () => void;
    textTap?: (uv?: { x: number; y: number }) => void;
    textHit?: (uv?: { x: number; y: number }) => boolean;
    textButtonHit?: (uv?: { x: number; y: number }) => boolean;
    setTextExpanded?: (expanded: boolean) => boolean;
};
const radians = (n: number) => THREE.MathUtils.degToRad(n);
const easing = {
    linear: (t: number) => t,
    easeIn: (t: number) => t * t,
    easeOut: (t: number) => 1 - (1 - t) ** 2,
    easeInOut: (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
};

export async function buildScene(
    page: ManifestPage,
    assets: Record<string, ManifestAsset>,
    signal: AbortSignal,
    hooks: Hooks,
    options: { background?: boolean; bytes?: AssetCache; mediaPool?: MediaElementPool } = {},
) {
    const group = new THREE.Group();
    const nodes = new Map<string, Node>(),
        textures = new Set<THREE.Texture>(),
        media = new Set<HTMLMediaElement>();
    const audio = new Map<string, HTMLAudioElement>();
    const audioAssets = new Map<HTMLMediaElement, string>();
    type AudioRole = 'bgm' | 'voice' | 'interactive' | 'sfx';
    const BGM_DUCK_FACTOR = 0.3;
    const audioRoles = new Map<HTMLMediaElement, AudioRole>();
    const audioBaseVolume = new Map<HTMLMediaElement, number>();
    const audioOverlay = new Set<HTMLMediaElement>();
    const audioWaiters = new Map<
        HTMLMediaElement,
        Set<(reason: 'ended' | 'interrupted' | 'error') => void>
    >();
    const playAttempts = new WeakMap<HTMLMediaElement, number>();
    const blockedMedia = new Set<HTMLMediaElement>();
    const suspendedMedia = new Set<HTMLMediaElement>();
    const pendingMedia = new Set<HTMLMediaElement>();
    let suspended = false;
    let dirty = true;
    let modelControls: ModelControls | undefined;
    let controlAnimations: ModelControlAnimations | undefined;
    let lifecycle = 0;
    const blobUrls: string[] = [];
    const mediaListeners: (() => void)[] = [];
    let audioChannel = 0,
        videoChannel = 0;
    const draco = new DRACOLoader().setDecoderPath('/vendor/draco-0.161.0/');
    const loader = new GLTFLoader().setDRACOLoader(draco);
    let muted = false,
        disposed = false;
    const activeTweens = new Map<string, AbortController>();
    const materialDefaults = new WeakMap<
        THREE.Material,
        { opacity: number; transparent: boolean }
    >();
    const visibilityGeneration = new Map<string, number>();
    const animationListeners = new Map<string, () => void>();
    const visibilityProgress = new Map<string, number>();
    const visibilityTarget = new Map<string, boolean>();
    const runner = new InteractionRunner(page.scene.interactions, execute, hooks.notice, sleep, {
        ...hooks,
        pageId: page.pageId,
        visible: (id) => nodes.get(id)?.root.visible || false,
        question: hooks.question || askWorkflowQuestion,
    });
    runner.onStep = hooks.step;
    function dispose() {
        if (disposed) return;
        disposed = true;
        runner.dispose();
        settleAllAudioWaiters('interrupted');
        modelControls?.dispose();
        controlAnimations?.dispose();
        for (const cleanup of animationListeners.values()) cleanup();
        for (const tween of activeTweens.values()) tween.abort();
        for (const remove of mediaListeners) remove();
        for (const item of media) {
            item.pause();
            if (!options.mediaPool) {
                item.removeAttribute('src');
                item.load();
            }
        }
        for (const node of nodes.values()) {
            node.releaseAudio?.();
            node.audioCard?.dispose();
            node.mixer?.stopAllAction();
            if (node.mixer) node.mixer.uncacheRoot(node.mixer.getRoot());
        }
        for (const item of media) options.mediaPool?.release(item);
        group.traverse((object) => {
            if (!(object instanceof THREE.Mesh) && !(object instanceof THREE.Line)) return;
            object.geometry.dispose();
            for (const material of Array.isArray(object.material)
                ? object.material
                : [object.material]) {
                for (const value of Object.values(material))
                    if (value instanceof THREE.Texture) textures.add(value);
                material.dispose();
            }
        });
        for (const texture of textures) {
            if (texture.image instanceof ImageBitmap) texture.image.close();
            texture.dispose();
        }
        for (const url of blobUrls) URL.revokeObjectURL(url);
        draco.dispose();
        group.clear();
    }
    const readBytes = (url: string, limit?: number) =>
        options.bytes ? options.bytes.get(url, signal, limit) : fetchBytes(url, signal, limit);
    async function imageBitmap(url: string, flipY = false) {
        const bytes = await readBytes(url, 20 * 1024 * 1024);
        signal.throwIfAborted();
        try {
            return await createImageBitmap(new Blob([bytes]), {
                imageOrientation: flipY ? 'flipY' : 'from-image',
            });
        } catch (error) {
            if (!signal.aborted) options.bytes?.delete(url);
            throw error;
        }
    }
    async function texture(url: string) {
        signal.throwIfAborted();
        const bitmap = await imageBitmap(url, true);
        if (signal.aborted || disposed) {
            bitmap.close();
            signal.throwIfAborted();
            throw new Error('Đã dừng tải trang.');
        }
        const result = new THREE.Texture(bitmap);
        result.colorSpace = THREE.SRGBColorSpace;
        result.needsUpdate = true;
        textures.add(result);
        return result;
    }
    async function textImage(url: string) {
        const bitmap = await imageBitmap(url);
        try {
            signal.throwIfAborted();
            const scale = Math.min(1, 1024 / bitmap.width, 640 / bitmap.height);
            const image = document.createElement('canvas');
            image.width = Math.max(1, Math.ceil(bitmap.width * scale));
            image.height = Math.max(1, Math.ceil(bitmap.height * scale));
            const context = image.getContext('2d');
            if (!context) throw new Error('Không tạo được ảnh xem trước.');
            context.drawImage(bitmap, 0, 0, image.width, image.height);
            return image;
        } finally {
            bitmap.close();
        }
    }
    const plane = (width: number, height: number, material: THREE.Material) =>
        new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    const material = (map: THREE.Texture) =>
        new THREE.MeshBasicMaterial({ map, transparent: true, side: THREE.DoubleSide });
    function isAudioElement(element: HTMLMediaElement) {
        return audioAssets.has(element);
    }
    function baseVolumeFor(element: HTMLMediaElement) {
        const stored = audioBaseVolume.get(element);
        if (stored !== undefined) return stored;
        return typeof element.volume === 'number' && Number.isFinite(element.volume)
            ? element.volume
            : 1;
    }
    function isPlayingElement(element: HTMLMediaElement) {
        return (!element.paused || pendingMedia.has(element)) && !element.ended && !element.error;
    }
    function isForegroundRole(role: AudioRole | undefined) {
        return role === 'voice' || role === 'interactive';
    }
    function hasDuckingSource() {
        for (const element of media) {
            if (!isPlayingElement(element)) continue;
            if (isAudioElement(element)) {
                const role = audioRoles.get(element);
                if (role === 'voice' || (role === 'interactive' && !audioOverlay.has(element))) {
                    return true;
                }
                continue;
            }
            const node = [...nodes.values()].find((item) => item.video === element);
            const mutedVideo = element.muted || (node?.spec.type === 'video' && node.spec.muted);
            const videoVolume =
                node?.spec.type === 'video'
                    ? node.spec.volume
                    : typeof element.volume === 'number'
                      ? element.volume
                      : 1;
            if (!mutedVideo && videoVolume > 0) return true;
        }
        return false;
    }
    function applyAudioVolume(element: HTMLMediaElement, ducked = hasDuckingSource()) {
        const base = baseVolumeFor(element);
        if (!audioBaseVolume.has(element)) audioBaseVolume.set(element, base);
        const factor = audioRoles.get(element) === 'bgm' && ducked ? BGM_DUCK_FACTOR : 1;
        element.volume = Math.max(0, Math.min(1, base * factor));
    }
    function syncBgmDucking() {
        const ducked = hasDuckingSource();
        for (const element of media) {
            if (isAudioElement(element) && audioRoles.get(element) === 'bgm') {
                applyAudioVolume(element, ducked);
            }
        }
    }
    function setAudioVolume(element: HTMLMediaElement, volume: number) {
        audioBaseVolume.set(element, Math.max(0, Math.min(1, volume)));
        applyAudioVolume(element);
    }
    function settleAudioWaiters(
        element: HTMLMediaElement,
        reason: 'ended' | 'interrupted' | 'error',
    ) {
        const waiters = audioWaiters.get(element);
        if (!waiters?.size) return;
        audioWaiters.delete(element);
        for (const settle of [...waiters]) settle(reason);
    }
    function settleAllAudioWaiters(reason: 'ended' | 'interrupted' | 'error') {
        for (const element of [...audioWaiters.keys()]) settleAudioWaiters(element, reason);
    }
    function stopAudioElement(
        element: HTMLMediaElement,
        reason: 'interrupted' | 'error' = 'interrupted',
    ) {
        playAttempts.set(element, (playAttempts.get(element) || 0) + 1);
        pendingMedia.delete(element);
        suspendedMedia.delete(element);
        blockedMedia.delete(element);
        audioOverlay.delete(element);
        element.pause();
        try {
            element.currentTime = 0;
        } catch {}
        settleAudioWaiters(element, reason);
    }
    function interruptConflictingAudio(
        target: HTMLAudioElement,
        mode: 'channel' | 'all' | 'none' = 'channel',
    ) {
        if (mode === 'none') return;
        const targetRole = audioRoles.get(target) ?? 'interactive';
        for (const element of media) {
            if (!isAudioElement(element) || element === target) continue;
            if (mode === 'all') {
                stopAudioElement(element, 'interrupted');
                continue;
            }
            if (audioOverlay.has(element)) continue;
            const role = audioRoles.get(element) ?? 'interactive';
            if (
                (targetRole === 'bgm' && role === 'bgm') ||
                (isForegroundRole(targetRole) && isForegroundRole(role))
            ) {
                stopAudioElement(element, 'interrupted');
            }
        }
    }
    function awaitAudioEnd(element: HTMLAudioElement, waitSignal: AbortSignal) {
        waitSignal.throwIfAborted();
        return new Promise<void>((resolve, reject) => {
            let settled = false;
            const cleanup = () => {
                if (settled) return;
                settled = true;
                audioWaiters.get(element)?.delete(settle);
                waitSignal.removeEventListener('abort', onAbort);
            };
            const settle = (reason: 'ended' | 'interrupted' | 'error') => {
                cleanup();
                if (reason === 'ended') resolve();
                else if (reason === 'error') reject(new Error('Không phát được âm thanh.'));
                else reject(new InteractionCancelledError());
            };
            const onAbort = () => {
                cleanup();
                stopAudioElement(element, 'interrupted');
                syncBgmDucking();
                reject(waitSignal.reason);
            };
            let waiters = audioWaiters.get(element);
            if (!waiters) {
                waiters = new Set();
                audioWaiters.set(element, waiters);
            }
            waiters.add(settle);
            waitSignal.addEventListener('abort', onAbort, { once: true });
        });
    }
    function safePlay(element: HTMLMediaElement) {
        if (disposed) return;
        if (suspended) {
            suspendedMedia.add(element);
            return;
        }
        const attempt = (playAttempts.get(element) || 0) + 1;
        playAttempts.set(element, attempt);
        pendingMedia.add(element);
        syncBgmDucking();
        // Some engines throw synchronously. Preserve the gesture by calling play directly.
        let playing: Promise<void> | undefined;
        try {
            playing = element.play();
        } catch (error) {
            playing = Promise.reject(error);
        }
        playing
            ?.then(() => {
                if (!disposed && playAttempts.get(element) === attempt) {
                    pendingMedia.delete(element);
                    blockedMedia.delete(element);
                    if (suspended) {
                        suspendedMedia.add(element);
                        element.pause();
                    }
                    syncBgmDucking();
                }
            })
            .catch((error: unknown) => {
                if (disposed || signal.aborted || playAttempts.get(element) !== attempt) return;
                pendingMedia.delete(element);
                if (error instanceof Error && error.name === 'AbortError') {
                    if (isAudioElement(element)) {
                        settleAudioWaiters(element, 'interrupted');
                    }
                    syncBgmDucking();
                    return;
                }
                dirty = true;
                blockedMedia.add(element);
                if (isAudioElement(element)) settleAudioWaiters(element, 'error');
                syncBgmDucking();
                for (const node of nodes.values())
                    if (node.audio === element)
                        node.audioCard?.setPlayback({
                            playing: false,
                            waiting: false,
                            currentTime: element.currentTime || 0,
                            duration: Number.isFinite(element.duration) ? element.duration : 0,
                            error: 'Không phát được âm thanh. Hãy thử lại.',
                        });
                const permission = error instanceof Error && error.name === 'NotAllowedError';
                hooks.notice(
                    permission
                        ? 'Chạm để cho phép phát âm thanh/video của sách.'
                        : 'Không phát được âm thanh/video. Hãy thử lại hoặc kiểm tra tệp.',
                    { kind: 'error', action: 'media', mediaPermission: permission },
                );
            });
    }
    function getAudio(id: string, key = id, defaultRole: AudioRole = 'interactive') {
        let element = audio.get(key);
        if (element) {
            if (!audioRoles.has(element)) audioRoles.set(element, defaultRole);
            return element;
        }
        const asset = assets[id];
        if (asset?.type !== 'AUDIO') throw new Error('Thiếu tài nguyên âm thanh.');
        element =
            options.mediaPool?.audio(
                key === 'background' || key === 'narration' ? key : `audio:${audioChannel++}`,
            ) ?? new Audio();
        element.crossOrigin = 'anonymous';
        element.preload = 'metadata';
        element.src = asset.url;
        element.muted = muted;
        audioRoles.set(element, defaultRole);
        setAudioVolume(element, 1);
        const audioElement = element;
        const syncPlaybackState = () => {
            if (!disposed) syncBgmDucking();
        };
        const onEnded = () => {
            pendingMedia.delete(audioElement);
            audioOverlay.delete(audioElement);
            settleAudioWaiters(audioElement, 'ended');
            syncPlaybackState();
        };
        const onError = () => {
            pendingMedia.delete(audioElement);
            audioOverlay.delete(audioElement);
            settleAudioWaiters(audioElement, 'error');
            syncPlaybackState();
            if (!disposed)
                hooks.notice('Không tải được âm thanh. Kiểm tra tài nguyên hoặc thử lại.', {
                    kind: 'error',
                    action: 'media',
                });
        };
        for (const event of ['play', 'playing', 'pause']) {
            audioElement.addEventListener(event, syncPlaybackState);
        }
        audioElement.addEventListener('ended', onEnded);
        audioElement.addEventListener('error', onError);
        mediaListeners.push(() => {
            for (const event of ['play', 'playing', 'pause']) {
                audioElement.removeEventListener(event, syncPlaybackState);
            }
            audioElement.removeEventListener('ended', onEnded);
            audioElement.removeEventListener('error', onError);
        });
        audio.set(key, element);
        audioAssets.set(element, id);
        media.add(element);
        return element;
    }
    function stopMedia() {
        pendingMedia.clear();
        suspendedMedia.clear();
        blockedMedia.clear();
        audioOverlay.clear();
        for (const element of media) {
            if (isAudioElement(element)) {
                stopAudioElement(element, 'interrupted');
            } else {
                playAttempts.set(element, (playAttempts.get(element) || 0) + 1);
                element.pause();
                try {
                    element.currentTime = 0;
                } catch {}
            }
        }
        syncBgmDucking();
    }
    async function tween(
        key: string,
        duration: number,
        signal: AbortSignal,
        update: (progress: number) => void,
    ) {
        activeTweens.get(key)?.abort();
        const local = new AbortController();
        activeTweens.set(key, local);
        const combined = AbortSignal.any([signal, local.signal]);
        const start = performance.now();
        try {
            if (!duration) {
                combined.throwIfAborted();
                update(1);
                dirty = true;
                return true;
            }
            while (true) {
                combined.throwIfAborted();
                const t = Math.min(1, (performance.now() - start) / duration);
                update(t);
                dirty = true;
                if (t === 1) break;
                await sleep(16, combined);
            }
            return true;
        } catch (error) {
            if (!local.signal.aborted) throw error;
            return false;
        } finally {
            if (activeTweens.get(key) === local) activeTweens.delete(key);
        }
    }
    async function execute(action: Exclude<Action, { type: 'wait' }>, actionSignal: AbortSignal) {
        dirty = true;
        hooks.log(action.type);
        if (action.type === 'controlModel') {
            if (action.operation === 'reset') {
                const key = `${action.objectId}:transform`;
                activeTweens.get(key)?.abort();
                activeTweens.delete(key);
            }
            modelControls?.command(action.objectId, action.operation);
            return;
        }
        if (action.type === 'playAudio') {
            actionSignal.throwIfAborted();
            const fallbackRole: AudioRole = action.loop ? 'bgm' : 'interactive';
            const element = getAudio(action.assetId, action.assetId, fallbackRole);
            const isPageChannel =
                audio.get('background') === element || audio.get('narration') === element;
            const isCardAudio = [...nodes.values()].some((node) => node.audio === element);
            if (!isPageChannel && (!isCardAudio || action.loop)) {
                audioRoles.set(element, fallbackRole);
            }
            const mode = action.interrupt ?? 'channel';
            const wait = Boolean(action.waitForEnd && !action.loop);
            settleAudioWaiters(element, 'interrupted');
            interruptConflictingAudio(element, mode);
            if (mode === 'none') audioOverlay.add(element);
            else audioOverlay.delete(element);
            element.loop = action.loop;
            setAudioVolume(element, action.volume);
            try {
                element.currentTime = 0;
            } catch {}
            const completion = wait ? awaitAudioEnd(element, actionSignal) : undefined;
            safePlay(element);
            syncBgmDucking();
            if (completion) await completion;
            return;
        }
        if (action.type === 'stopAudio') {
            for (const element of media) {
                if (
                    isAudioElement(element) &&
                    (!action.assetId || audioAssets.get(element) === action.assetId)
                ) {
                    stopAudioElement(element, 'interrupted');
                }
            }
            syncBgmDucking();
            return;
        }
        if (action.type === 'openUrl') {
            hooks.link(action.url);
            return;
        }
        if (!('objectId' in action)) return;
        const node = nodes.get(action.objectId);
        if (!node) throw new Error('Không tìm thấy đối tượng của hành động.');
        if (action.type === 'playAnimation') {
            controlAnimations?.release(action.objectId);
            const clip = node.clips?.find((clip) => clip.name === action.clip);
            if (!clip || !node.mixer) throw new Error(`Mô hình không có clip “${action.clip}”.`);
            animationListeners.get(action.objectId)?.();
            node.mixer.stopAllAction();
            const animation = node.mixer.clipAction(clip);
            animation.reset();
            animation.setLoop(
                action.loop ? THREE.LoopRepeat : THREE.LoopOnce,
                action.loop ? Infinity : 1,
            );
            animation.clampWhenFinished = !action.loop;
            animation.play();
            if (!action.loop) {
                const mixer = node.mixer;
                const finished = (event: { action: THREE.AnimationAction }) => {
                    if (event.action !== animation) return;
                    cleanup();
                    if (!disposed && !suspended)
                        void runner.fire({
                            type: 'onAnimationEnd',
                            objectId: action.objectId,
                            clip: action.clip,
                        });
                };
                const cleanup = () => {
                    mixer.removeEventListener('finished', finished);
                    animationListeners.delete(action.objectId);
                };
                animationListeners.set(action.objectId, cleanup);
                mixer.addEventListener('finished', finished);
            }
            return;
        }
        if (action.type === 'playVideo') {
            if (!node.video) throw new Error('Đối tượng không phải video.');
            safePlay(node.video);
            return;
        }
        if (action.type === 'setVisible' || action.type === 'toggleVisible') {
            const currentTarget = visibilityTarget.get(node.spec.id) ?? node.root.visible;
            const visible = action.type === 'setVisible' ? action.value : !currentTarget;
            visibilityTarget.set(node.spec.id, visible);
            const generation = (visibilityGeneration.get(node.spec.id) || 0) + 1;
            visibilityGeneration.set(node.spec.id, generation);
            // Root visibility is separate from author-defined opacity of image/materials.
            const materials: { material: THREE.Material; opacity: number; transparent: boolean }[] =
                [];
            node.root.traverse((object) => {
                if (object instanceof THREE.Mesh)
                    for (const mat of Array.isArray(object.material)
                        ? object.material
                        : [object.material]) {
                        let base = materialDefaults.get(mat);
                        if (!base) {
                            base = { opacity: mat.opacity, transparent: mat.transparent };
                            materialDefaults.set(mat, base);
                        }
                        materials.push({ material: mat, ...base });
                    }
            });
            const start = visibilityProgress.get(node.spec.id) ?? (node.root.visible ? 1 : 0);
            // Hiding an already hidden object must not briefly satisfy a visible condition.
            node.root.visible = visible || start > 0;
            runner.progress.notify();
            let completed = false;
            try {
                completed = await tween(
                    `${node.spec.id}:visible`,
                    action.durationMs,
                    actionSignal,
                    (t) => {
                        const opacity = THREE.MathUtils.lerp(start, visible ? 1 : 0, t);
                        visibilityProgress.set(node.spec.id, opacity);
                        for (const item of materials) {
                            item.material.transparent = true;
                            item.material.opacity = item.opacity * opacity;
                        }
                    },
                );
                if (completed && visibilityGeneration.get(node.spec.id) === generation) {
                    node.root.visible = visible;
                    runner.progress.notify();
                    visibilityProgress.set(node.spec.id, visible ? 1 : 0);
                }
            } finally {
                if (completed && visibilityGeneration.get(node.spec.id) === generation)
                    for (const item of materials) {
                        item.material.opacity = item.opacity;
                        item.material.transparent = item.transparent;
                    }
            }
            return;
        }
        if (action.type === 'transformTo') {
            const before = {
                position: node.root.position.clone(),
                rotation: new THREE.Vector3(
                    node.root.rotation.x,
                    node.root.rotation.y,
                    node.root.rotation.z,
                ),
                scale: node.root.scale.clone(),
            };
            await tween(`${node.spec.id}:transform`, action.durationMs, actionSignal, (t) => {
                const amount = easing[action.easing](t);
                if (action.position)
                    node.root.position.lerpVectors(
                        before.position,
                        new THREE.Vector3(...action.position),
                        amount,
                    );
                if (action.rotation) {
                    const value = new THREE.Vector3().lerpVectors(
                        before.rotation,
                        new THREE.Vector3(...action.rotation.map(radians)),
                        amount,
                    );
                    node.root.rotation.set(value.x, value.y, value.z);
                }
                if (action.scale)
                    node.root.scale.lerpVectors(
                        before.scale,
                        new THREE.Vector3(...action.scale),
                        amount,
                    );
            });
        }
    }
    try {
        if (options.background !== false) {
            const background = await texture(page.imageUrl);
            signal.throwIfAborted();
            const paper = plane(
                1,
                page.aspect,
                new THREE.MeshBasicMaterial({
                    color: 0xffffff,
                    side: THREE.DoubleSide,
                    polygonOffset: true,
                    polygonOffsetFactor: 1,
                    polygonOffsetUnits: 1,
                }),
            );
            paper.position.z = -0.003;
            paper.name = 'page-background';
            group.add(paper);
            const bitmap = background.image as ImageBitmap;
            const size = pageImageSize(bitmap.width, bitmap.height, page.aspect);
            const paperImage = plane(
                size.width,
                size.height,
                new THREE.MeshBasicMaterial({ map: background, side: THREE.DoubleSide }),
            );
            paperImage.position.copy(paper.position);
            paperImage.name = 'page-background-image';
            group.add(paperImage);
        }
        // Sequential loading bounds peak memory and makes cancellation deterministic.
        for (const spec of page.scene.objects) {
            signal.throwIfAborted();
            const root = new THREE.Group();
            root.name = spec.id;
            root.position.fromArray(spec.transform.position);
            root.rotation.set(
                ...(spec.transform.rotation.map(radians) as [number, number, number]),
            );
            root.scale.fromArray(spec.transform.scale);
            root.visible = spec.visible;
            root.userData.objectId = spec.id;
            const node: Node = { spec, root, billboard: createBillboard(root) };
            nodes.set(spec.id, node);
            group.add(root);
            if (spec.type === 'model') {
                const asset = assets[spec.assetId];
                if (asset?.type !== 'MODEL') throw new Error('Thiếu tài nguyên mô hình.');
                const bytes = await readBytes(asset.url, MODEL_MAX_DOWNLOAD_BYTES);
                // GLTFLoader r161 slices GLB chunks/bufferViews before Draco transfers them.
                // The original cached buffer remains read-only and reusable by later pages.
                const gltf = await loader
                    .parseAsync(bytes, new URL('.', asset.url).href)
                    .catch((error) => {
                        if (!signal.aborted) options.bytes?.delete(asset.url);
                        throw error;
                    });
                node.billboard.content.add(gltf.scene);
                node.mixer = new THREE.AnimationMixer(gltf.scene);
                node.clips = gltf.animations;
            } else if (spec.type === 'image') {
                const asset = assets[spec.assetId];
                if (asset?.type !== 'IMAGE') throw new Error('Thiếu tài nguyên ảnh.');
                const map = await texture(asset.url);
                const mat = material(map);
                mat.opacity = spec.opacity;
                const image = map.image as ImageBitmap;
                node.billboard.content.add(plane(1, image.height / image.width, mat));
            } else if (spec.type === 'text' || spec.type === 'label') {
                const presentation = spec.presentation;
                const visual = await createTextVisual(spec, {
                    imageUrl:
                        presentation?.kind === 'screen' && presentation.imageAssetId
                            ? assets[presentation.imageAssetId]?.url
                            : undefined,
                    signal,
                    loadImage: options.bytes ? textImage : undefined,
                });
                node.billboard.content.add(visual.group);
                node.textTap = visual.tap ?? visual.next;
                node.textHit = visual.isHit;
                node.textButtonHit = visual.isButtonHit;
                node.setTextExpanded = visual.setExpanded;
                if (presentation?.kind === 'annotation' && presentation.description) {
                    node.textTap = visual.toggleDescription
                        ? () => {
                              visual.toggleDescription?.();
                          }
                        : () => hooks.notice(presentation.description);
                }
                if (
                    presentation?.kind === 'screen' &&
                    presentation.buttonLabel &&
                    presentation.buttonUrl
                ) {
                    const url = presentation.buttonUrl;
                    node.textTap = (uv) => {
                        if (!node.textButtonHit || node.textButtonHit(uv)) hooks.link(url);
                    };
                }
            } else if (spec.type === 'video') {
                const asset = assets[spec.assetId];
                if (asset?.type !== 'VIDEO') throw new Error('Thiếu tài nguyên video.');
                const element =
                    options.mediaPool?.video(`video:${videoChannel++}`) ??
                    document.createElement('video');
                element.crossOrigin = 'anonymous';
                element.playsInline = true;
                element.preload = 'metadata';
                element.loop = spec.loop;
                element.muted = spec.muted;
                element.volume = spec.volume;
                element.src = asset.url;
                node.video = element;
                media.add(element);
                const onError = () => {
                    if (!disposed)
                        hooks.notice('Không tải được video của trang.', {
                            kind: 'error',
                            action: 'media',
                        });
                };
                element.addEventListener('error', onError);
                mediaListeners.push(() => element.removeEventListener('error', onError));
                const map = new THREE.VideoTexture(element);
                map.colorSpace = THREE.SRGBColorSpace;
                textures.add(map);
                const surface = plane(
                    1,
                    (asset.meta?.height || 1) / (asset.meta?.width || 1),
                    material(map),
                );
                if (!asset.meta?.width || !asset.meta?.height) {
                    const onMetadata = () => {
                        if (
                            disposed ||
                            signal.aborted ||
                            !element.videoWidth ||
                            !element.videoHeight
                        )
                            return;
                        surface.geometry.dispose();
                        surface.geometry = new THREE.PlaneGeometry(
                            1,
                            element.videoHeight / element.videoWidth,
                        );
                        dirty = true;
                    };
                    element.addEventListener('loadedmetadata', onMetadata, { once: true });
                    mediaListeners.push(() =>
                        element.removeEventListener('loadedmetadata', onMetadata),
                    );
                }
                node.billboard.content.add(surface);
                const hint = new THREE.Group();
                hint.name = 'video-play-hint';
                hint.position.z = 0.001;
                hint.add(
                    new THREE.Mesh(
                        new THREE.CircleGeometry(0.065, 24),
                        new THREE.MeshBasicMaterial({
                            color: 0x252525,
                            transparent: true,
                            opacity: 0.8,
                            side: THREE.DoubleSide,
                        }),
                    ),
                );
                const triangle = new THREE.Shape()
                    .moveTo(-0.02, -0.03)
                    .lineTo(0.035, 0)
                    .lineTo(-0.02, 0.03)
                    .closePath();
                const icon = new THREE.Mesh(
                    new THREE.ShapeGeometry(triangle),
                    new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }),
                );
                icon.position.z = 0.0001;
                hint.add(icon);
                node.billboard.content.add(hint);
                const refreshVideo = () => {
                    hint.visible = element.paused || element.ended;
                    dirty = true;
                    syncBgmDucking();
                };
                for (const event of ['playing', 'pause', 'ended', 'loadeddata', 'seeked']) {
                    element.addEventListener(event, refreshVideo);
                    mediaListeners.push(() => element.removeEventListener(event, refreshVideo));
                }
            } else if (spec.type === 'hotspot') {
                const hitArea = plane(
                    spec.size[0],
                    spec.size[1],
                    new THREE.MeshBasicMaterial({
                        transparent: true,
                        opacity: 0,
                        side: THREE.DoubleSide,
                        depthWrite: false,
                    }),
                );
                node.billboard.content.add(hitArea);
                if (spec.showHint) {
                    const radius = Math.min(spec.size[0], spec.size[1]) * 0.25;
                    const hint = new THREE.Mesh(
                        new THREE.RingGeometry(radius * 0.7, radius, 32),
                        new THREE.MeshBasicMaterial({
                            color: 0x252525,
                            transparent: true,
                            opacity: 0.65,
                            side: THREE.DoubleSide,
                            depthWrite: false,
                        }),
                    );
                    hint.position.z = 0.0001;
                    node.billboard.content.add(hint);
                }
            } else if (spec.type === 'audio') {
                const role: AudioRole =
                    spec.audioKind === 'VOICE' ? 'voice' : spec.audioKind === 'SFX' ? 'sfx' : 'bgm';
                const element = getAudio(spec.assetId, `object:${spec.id}`, role);
                node.audio = element;
                element.loop = spec.loop;
                setAudioVolume(element, spec.volume);
                const card = createAudioCard(spec, assets[spec.assetId]?.meta?.durationSec);
                node.audioCard = card;
                node.billboard.content.add(card.group);
                node.releaseAudio = observeAudio(element, (state) => {
                    card.setPlayback(state);
                    dirty = true;
                });
                // Asset actions control the first visible player for this asset as well.
                if (!audio.has(spec.assetId)) audio.set(spec.assetId, element);
            }
        }
        if (page.settings.backgroundAudioAssetId) {
            const element = getAudio(page.settings.backgroundAudioAssetId, 'background', 'bgm');
            if (!audio.has(page.settings.backgroundAudioAssetId))
                audio.set(page.settings.backgroundAudioAssetId, element);
        }
        if (page.settings.narrationAssetId) {
            const element = getAudio(page.settings.narrationAssetId, 'narration', 'voice');
            if (!audio.has(page.settings.narrationAssetId))
                audio.set(page.settings.narrationAssetId, element);
        }
        signal.throwIfAborted();
        controlAnimations = new ModelControlAnimations(nodes, (id) => {
            animationListeners.get(id)?.();
        });
        modelControls = new ModelControls(
            nodes,
            page.aspect,
            (id) => activeTweens.has(`${id}:transform`),
            (id, motion) => controlAnimations?.set(id, motion),
        );
        return {
            group,
            runner,
            nodes,
            async previewMovement(actions: Action[], signal: AbortSignal) {
                for (const action of actions) {
                    signal.throwIfAborted();
                    if (action.type !== 'transformTo' && action.type !== 'wait')
                        throw new Error('Chạy thử chuyển động chỉ hỗ trợ chuyển đổi và chờ.');
                    const delay = action.type === 'wait' ? action.ms : action.delayMsSchema;
                    if (delay) await sleep(delay, signal);
                    if (action.type === 'transformTo') await execute(action, signal);
                }
            },
            modelControls,
            attachControls(host: HTMLElement, keyboardTarget: HTMLElement) {
                modelControls?.attach(host, keyboardTarget);
            },
            startControls() {
                modelControls?.activate();
            },
            markerFound() {
                modelControls?.pause(false);
                if (!disposed) void runner.fire({ type: 'onMarkerFound' });
            },
            markerLost() {
                modelControls?.pause(true);
                if (!disposed) void runner.fire({ type: 'onMarkerLost' });
            },
            advanceHiddenAnimations(delta: number) {
                if (disposed || suspended) return;
                for (const id of animationListeners.keys()) {
                    const node = nodes.get(id);
                    if (node && !node.root.visible) node.mixer?.update(delta);
                }
            },
            needsFrame() {
                if (disposed) return false;
                if (dirty) return true;
                if (suspended) return false;
                if (activeTweens.size) return true;
                if (modelControls?.needsUpdate()) return true;
                for (const node of nodes.values()) {
                    if (!node.root.visible) continue;
                    if (node.video && !node.video.paused && !node.video.ended) return true;
                    if (node.clips?.some((clip) => node.mixer?.existingAction(clip)?.isRunning()))
                        return true;
                }
                return false;
            },
            update(delta: number, camera: THREE.Camera) {
                modelControls?.update(delta);
                if (!suspended) controlAnimations?.update(delta);
                for (const node of nodes.values()) {
                    if (!suspended) node.mixer?.update(delta);
                    const spec = node.spec;
                    node.billboard.update(
                        camera,
                        facesCamera(spec),
                        (spec.type === 'text' || spec.type === 'label') &&
                            spec.presentation?.kind !== 'extruded',
                    );
                }
                dirty = false;
            },
            start() {
                dirty = true;
                modelControls?.start();
                suspended = false;
                suspendedMedia.clear();
                lifecycle++;
                runner.cancelAll();
                for (const node of nodes.values()) {
                    if (node.spec.type === 'audio' && node.spec.autoplay && node.audio) {
                        interruptConflictingAudio(node.audio, 'channel');
                        safePlay(node.audio);
                    }
                    if (node.spec.type === 'video' && node.spec.autoplay && node.video)
                        safePlay(node.video);
                    if (
                        node.spec.type === 'model' &&
                        node.spec.animation?.autoplay &&
                        !(
                            node.spec.controls?.enabled &&
                            (node.spec.controls.idleClip || node.spec.controls.moveClip)
                        )
                    )
                        void execute(
                            {
                                type: 'playAnimation',
                                objectId: node.spec.id,
                                clip: node.spec.animation.clip,
                                loop: node.spec.animation.loop,
                                delayMsSchema: 0,
                            },
                            signal,
                        ).catch((error) => hooks.notice(error.message));
                }
                if (page.settings.backgroundAudioAssetId) {
                    const element = getAudio(
                        page.settings.backgroundAudioAssetId,
                        'background',
                        'bgm',
                    );
                    element.loop = page.settings.backgroundLoop;
                    interruptConflictingAudio(element, 'channel');
                    safePlay(element);
                }
                if (page.settings.narrationAssetId) {
                    const element = getAudio(page.settings.narrationAssetId, 'narration', 'voice');
                    interruptConflictingAudio(element, 'channel');
                    safePlay(element);
                }
                syncBgmDucking();
                void runner.fire({ type: 'onPageEnter' });
            },
            suspend() {
                if (disposed || suspended) return;
                modelControls?.pause(true);
                suspended = true;
                for (const element of media) {
                    if (!element.paused || pendingMedia.has(element)) {
                        const isShortSfx =
                            isAudioElement(element) &&
                            (audioRoles.get(element) === 'sfx' || audioOverlay.has(element));
                        pendingMedia.delete(element);
                        playAttempts.set(element, (playAttempts.get(element) || 0) + 1);
                        element.pause();
                        if (isShortSfx) {
                            try {
                                element.currentTime = 0;
                            } catch {}
                            settleAudioWaiters(element, 'interrupted');
                        } else {
                            suspendedMedia.add(element);
                        }
                    }
                }
                syncBgmDucking();
            },
            resume() {
                if (disposed || !suspended) return;
                modelControls?.pause(false);
                suspended = false;
                for (const element of suspendedMedia) safePlay(element);
                suspendedMedia.clear();
                syncBgmDucking();
            },
            async leave() {
                modelControls?.pause(true);
                const current = ++lifecycle;
                runner.cancelAll();
                stopMedia();
                const deadline = setTimeout(() => {
                    if (current === lifecycle) runner.cancelAll();
                }, 2000);
                try {
                    await runner.fire({ type: 'onPageLeave' });
                } finally {
                    clearTimeout(deadline);
                    if (current === lifecycle) stopMedia();
                }
            },
            pickTap(hits: THREE.Intersection[]) {
                const hasOwnTap = (id: string) =>
                    page.scene.interactions.some(
                        (rule) =>
                            rule.enabled &&
                            rule.trigger.type === 'onTap' &&
                            rule.trigger.objectId === id,
                    );
                const isMaterialVisible = (object: THREE.Object3D) => {
                    if (!(object instanceof THREE.Mesh)) return true;
                    const mats = Array.isArray(object.material)
                        ? object.material
                        : [object.material];
                    return mats.some((mat) => mat.visible !== false);
                };
                const isOverlayObject = (object: THREE.Object3D) => {
                    if (object.renderOrder >= 100) return true;
                    if (!(object instanceof THREE.Mesh)) return false;
                    const mats = Array.isArray(object.material)
                        ? object.material
                        : [object.material];
                    return mats.some((mat) => mat.depthTest === false);
                };
                const isInteractiveNode = (node: Node, uv?: { x: number; y: number }) => {
                    if (hasOwnTap(node.spec.id)) return true;
                    if (node.audio || node.video) return true;
                    if (node.textButtonHit) return node.textButtonHit(uv);
                    return Boolean(node.textTap);
                };
                let paperDistance = Number.POSITIVE_INFINITY;
                type Picked = { id: string; hit: THREE.Intersection };
                let overlayInteractive: Picked | null = null;
                let sceneInteractive: Picked | null = null;
                let overlayAny: Picked | null = null;
                let sceneAny: Picked | null = null;
                for (const hit of hits) {
                    let object: THREE.Object3D | null = hit.object;
                    let id: string | undefined;
                    let visible = isMaterialVisible(hit.object);
                    while (object) {
                        visible &&= object.visible;
                        if (object.userData.objectId) id = object.userData.objectId;
                        object = object.parent;
                    }
                    if (!visible) continue;
                    if (
                        hit.object.name === 'page-background' ||
                        hit.object.name === 'page-background-image'
                    ) {
                        paperDistance = Math.min(paperDistance, hit.distance);
                        continue;
                    }
                    if (!id) continue;
                    const node = nodes.get(id);
                    if (!node?.root.visible) continue;
                    if (visibilityTarget.get(id) === false) continue;
                    if (node.textHit && !node.textHit(hit.uv)) continue;
                    const overlay = isOverlayObject(hit.object);
                    if (!overlay && hit.distance > paperDistance + 1e-4) continue;
                    const interactive = isInteractiveNode(node, hit.uv);
                    const candidate = { id, hit };
                    if (overlay) {
                        if (interactive) overlayInteractive ??= candidate;
                        else overlayAny ??= candidate;
                    } else {
                        if (interactive) sceneInteractive ??= candidate;
                        else sceneAny ??= candidate;
                    }
                }
                return overlayInteractive ?? sceneInteractive ?? overlayAny ?? sceneAny;
            },
            tap(id: string, uv?: { x: number; y: number }) {
                if (disposed) return;
                dirty = true;
                const tapped = nodes.get(id);
                if (tapped?.root.visible) {
                    if (uv && tapped.textHit && !tapped.textHit(uv)) return;
                    const ownTap = page.scene.interactions.some(
                        (rule) =>
                            rule.enabled &&
                            rule.trigger.type === 'onTap' &&
                            rule.trigger.objectId === id,
                    );
                    if (tapped.audio && ((uv && tapped.audioCard?.isPlayHit(uv)) || !ownTap)) {
                        for (const [otherId, node] of nodes)
                            if (otherId !== id) node.setTextExpanded?.(false);
                        const element = tapped.audio;
                        if (element.paused || element.error) {
                            if (element.error) element.load();
                            audioOverlay.delete(element);
                            interruptConflictingAudio(element, 'channel');
                            safePlay(element);
                        } else {
                            playAttempts.set(element, (playAttempts.get(element) || 0) + 1);
                            pendingMedia.delete(element);
                            blockedMedia.delete(element);
                            element.pause();
                            settleAudioWaiters(element, 'interrupted');
                        }
                        syncBgmDucking();
                        hooks.tap?.(id);
                        return;
                    }
                    if (tapped.video && !ownTap) {
                        for (const [otherId, node] of nodes)
                            if (otherId !== id) node.setTextExpanded?.(false);
                        if (tapped.video.paused || tapped.video.error) {
                            if (tapped.video.error) tapped.video.load();
                            safePlay(tapped.video);
                        } else {
                            playAttempts.set(
                                tapped.video,
                                (playAttempts.get(tapped.video) || 0) + 1,
                            );
                            pendingMedia.delete(tapped.video);
                            blockedMedia.delete(tapped.video);
                            tapped.video.pause();
                        }
                        hooks.tap?.(id);
                        return;
                    }
                    for (const [otherId, node] of nodes)
                        if (otherId !== id) node.setTextExpanded?.(false);
                    if (tapped.textButtonHit) {
                        const hitButton = tapped.textButtonHit(uv);
                        if (hitButton) {
                            tapped.textTap?.(uv);
                            if (uv && ownTap) {
                                hooks.tap?.(id);
                                return;
                            }
                        }
                    } else {
                        tapped.textTap?.(uv);
                    }
                    hooks.tap?.(id);
                    void runner.fire({ type: 'onTap', objectId: id });
                }
            },
            mute(value: boolean) {
                muted = value;
                for (const element of media) {
                    const node = [...nodes.values()].find((node) => node.video === element);
                    element.muted =
                        value || (node?.spec.type === 'video' && node.spec.muted) || false;
                }
            },
            retryMedia(excludeObjectId?: string) {
                if (disposed || suspended) return;
                const excluded = excludeObjectId ? nodes.get(excludeObjectId) : undefined;
                for (const element of blockedMedia) {
                    if (element === excluded?.audio || element === excluded?.video) continue;
                    if (element.error) element.load();
                    safePlay(element);
                }
            },
            stopMedia,
            dispose,
        };
    } catch (error) {
        dispose();
        throw error;
    }
}
export type PageRuntime = Awaited<ReturnType<typeof buildScene>>;
