// ==UserScript==
// @name         VK Image View Hotkey
// @namespace    https://github.com/KasQad/
// @version      1.11.5
// @description  Open photo in new tab with hotkey and link
// @author       KasQad
// @homepageURL  https://github.com/KasQad/VK-Image-View-Hotkey
// @supportURL   https://github.com/KasQad/VK-Image-View-Hotkey/issues
// @updateURL    https://raw.githubusercontent.com/KasQad/VK-Image-View-Hotkey/main/vk-image-view-hotkey.user.js
// @downloadURL  https://raw.githubusercontent.com/KasQad/VK-Image-View-Hotkey/main/vk-image-view-hotkey.user.js
// @match        https://vk.com/*
// @match        https://vk.ru/*
// @grant        GM_openInTab
// @grant        GM_download
// ==/UserScript==

// === ЛОГИРОВАНИЕ ===
function log(...args) {
    console.log('[VK-Hotkey]', ...args);
}
function logErr(...args) {
    console.error('[VK-Hotkey]', ...args);
}

log('Скрипт загружен, v1.11.5');
log('Текущий адрес:', location.href);
log('GM_openInTab доступен:', typeof GM_openInTab);
log('GM_download доступен:', typeof GM_download);

// === КОНСТАНТЫ ===
const TOAST_SHOW_DURATION = 100;    // 0.1с - появление
const TOAST_DISPLAY_DURATION = 1000; // 1с - отображение
const TOAST_HIDE_DURATION = 300;    // 0.3с - исчезновение

// ВРЕМЕННО: false — кнопку «Ещё» не удаляем (для отладки/проверки меню)
const REMOVE_MORE_BUTTON = false;

// Селекторы (data-атрибуты и ARIA, не хэш-классы)
const SEL_VIEWER = '[data-photo-viewer-current="photo"]';
const SEL_DIALOG = '[role="dialog"][aria-modal="true"], [role="dialog"]';

// === TOAST УВЕДОМЛЕНИЕ ===
function showToast(message, duration) {
    if (duration === undefined) duration = TOAST_DISPLAY_DURATION;
    log('Toast:', message);

    const oldToast = document.querySelector('.my-toast');
    if (oldToast) oldToast.remove();

    const toast = document.createElement('div');
    toast.className = 'my-toast';
    toast.textContent = message;
    toast.style.cssText = [
        'position: fixed;',
        'top: 30px;',
        'left: 50%;',
        'transform: translateX(-50%);',
        'background: rgba(0, 0, 0, 0.8);',
        'color: white;',
        'padding: 12px 24px;',
        'border-radius: 8px;',
        'font-size: 14px;',
        'font-family: Arial, sans-serif;',
        'z-index: 999999;',
        'opacity: 0;',
        'transition: opacity ' + (TOAST_SHOW_DURATION / 1000) + 's ease;',
        'pointer-events: none;',
        'user-select: none;'
    ].join(' ');

    document.body.appendChild(toast);

    requestAnimationFrame(function() {
        toast.style.opacity = '1';
    });

    setTimeout(function() {
        toast.style.opacity = '0';
        setTimeout(function() { toast.remove(); }, TOAST_HIDE_DURATION);
    }, duration);
}

// === ПОИСК ЭЛЕМЕНТОВ НОВОЙ ВЁРСТКИ VKUI ===

function getViewerRoot() {
    const dialog = document.querySelector(SEL_DIALOG);
    return dialog || document;
}

function isViewerOpen() {
    return !!document.querySelector(SEL_VIEWER);
}

// Кнопка «Ещё» в панели действий просмотрщика
function findMoreButton() {
    const root = getViewerRoot();
    const buttons = root.querySelectorAll('button');
    for (let i = 0; i < buttons.length; i++) {
        const btn = buttons[i];
        if (btn.closest(SEL_VIEWER)) continue;
        const titled = btn.querySelector('span[title]');
        if (titled && titled.getAttribute('title').trim() === 'Ещё') return btn;
        if (btn.textContent.trim() === 'Ещё') return btn;
    }
    return null;
}

// === ПОЛУЧЕНИЕ ОРИГИНАЛА ===
// Оригинал нельзя вычислить из src: это другой файл (свой id) + подписанный u-токен.
// Единственный источник — пункт «Открыть оригинал» в меню «Ещё» (рендерится только после клика).
// Кликаем «Ещё» программно на момент Save/Open, читаем href пункта, меню закрываем.
// Фолбэк — текущий img.src (ресайз), он хотя бы открывается.

let cachedOriginal = { key: '', url: '' };

function sleep(ms) {
    return new Promise(function(resolve) { setTimeout(resolve, ms); });
}

function getCurrentImgSrc() {
    const photo = document.querySelector(SEL_VIEWER);
    if (!photo) return '';

    const img = photo.querySelector('img[alt="Фотография"][src]') || photo.querySelector('img[src]');
    if (!img || !img.src) return '';
    return img.src;
}

function findOriginalMenuItem() {
    const candidates = document.querySelectorAll('a[href], [role="menuitem"], [role="option"], button');
    for (let i = 0; i < candidates.length; i++) {
        const el = candidates[i];
        if (el.closest(SEL_VIEWER)) continue;
        const text = (el.textContent || '').trim();
        if (text === 'Открыть оригинал') return el;
    }
    return null;
}

function closeMoreMenu(moreBtn) {
    log('closeMoreMenu: старт | aria-expanded:', moreBtn ? moreBtn.getAttribute('aria-expanded') : 'нет кнопки');

    if (moreBtn && moreBtn.isConnected) {
        fireHoverAway(moreBtn);
        log('closeMoreMenu: после увода курсора aria-expanded:', moreBtn.getAttribute('aria-expanded'));
    }

    if (!moreBtn || moreBtn.getAttribute('aria-expanded') === 'true') {
        document.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true
        }));
        log('closeMoreMenu: Escape | aria-expanded:', moreBtn ? moreBtn.getAttribute('aria-expanded') : 'нет кнопки');
    }
}

function getCenter(el) {
    const r = el.getBoundingClientRect();
    return {
        x: Math.round(r.left + r.width / 2),
        y: Math.round(r.top + r.height / 2),
        rect: r
    };
}

function makeMouseBase(el) {
    const c = getCenter(el);
    // ВАЖНО: view: window НЕ передавать — в песочнице Tampermonkey window-прокси,
    // конструктор PointerEvent/MouseEvent падает с "Failed to convert value to 'Window'"
    return {
        x: c.x,
        y: c.y,
        rect: c.rect,
        base: { bubbles: true, cancelable: true, composed: true, clientX: c.x, clientY: c.y, button: 0 },
        ptr: { pointerId: 1, pointerType: 'mouse', isPrimary: true, width: 1, height: 1 }
    };
}

// Эмуляция НАВЕДЕНИЯ (меню «Ещё» у VK открывается на hover, клик не нужен)
// Возвращает true, если события удалось отправить
function fireHoverSequence(el) {
    const m = makeMouseBase(el);
    const base = m.base;
    const ptr = m.ptr;
    log('fireHoverSequence: центр:', m.x, m.y, '| rect:', m.rect.left, m.rect.top, m.rect.width, m.rect.height);

    let ok = true;
    function fire(Ctor, type, extra) {
        try {
            const init = Object.assign({}, base, ptr, extra || {});
            el.dispatchEvent(new Ctor(type, init));
            log('fireHoverSequence: ' + type + ' | aria-expanded=' + el.getAttribute('aria-expanded'));
        } catch (err) {
            ok = false;
            logErr('fireHoverSequence: ошибка ' + type + ':', err);
        }
    }

    fire(PointerEvent, 'pointerover', { buttons: 0, pressure: 0 });
    fire(PointerEvent, 'pointerenter', { buttons: 0, pressure: 0 });
    fire(MouseEvent, 'mouseover', { buttons: 0 });
    fire(MouseEvent, 'mouseenter', { buttons: 0 });
    fire(PointerEvent, 'pointermove', { buttons: 0, pressure: 0 });
    fire(MouseEvent, 'mousemove', { buttons: 0 });
    return ok;
}

// Увод курсора с кнопки (закрытие hover-меню)
function fireHoverAway(el) {
    const m = makeMouseBase(el);
    const base = m.base;
    const ptr = m.ptr;

    function fire(target, Ctor, type, extra) {
        try {
            const init = Object.assign({}, base, ptr, extra || {});
            target.dispatchEvent(new Ctor(type, init));
        } catch (err) {
            logErr('fireHoverAway: ошибка ' + type + ':', err);
        }
    }

    fire(el, PointerEvent, 'pointerout', { buttons: 0 });
    fire(el, PointerEvent, 'pointerleave', { buttons: 0 });
    fire(el, MouseEvent, 'mouseout', { buttons: 0 });
    fire(el, MouseEvent, 'mouseleave', { buttons: 0 });

    const far = Object.assign({}, base, ptr, { clientX: 1, clientY: 1, buttons: 0 });
    try {
        document.body.dispatchEvent(new PointerEvent('pointermove', far));
        document.body.dispatchEvent(new MouseEvent('mousemove', far));
    } catch (err) {
        logErr('fireHoverAway: ошибка move на body:', err);
    }
    log('fireHoverAway: курсор уведён | aria-expanded=' + el.getAttribute('aria-expanded'));
}

async function fetchOriginalFromMenu() {
    log('fetch: старт');
    const moreBtn = findMoreButton();
    if (!moreBtn) {
        logErr('fetch: кнопка «Ещё» не найдена');
        return '';
    }
    log('fetch: кнопка найдена | aria-expanded до наведения:', moreBtn.getAttribute('aria-expanded'), '| text:', moreBtn.textContent.trim(), '| class:', moreBtn.className);
    log('fetch: кнопка outerHTML:', (moreBtn.outerHTML || '').substring(0, 700));

    let hoverOk = false;
    try {
        hoverOk = fireHoverSequence(moreBtn);
    } catch (err) {
        logErr('fetch: ошибка эмуляции наведения:', err);
    }
    log('fetch: после наведения | hoverOk:', hoverOk, '| aria-expanded:', moreBtn.getAttribute('aria-expanded'), '| connected:', moreBtn.isConnected);

    if (!hoverOk) {
        logErr('fetch: события наведения не отправились, меню не жду');
        return '';
    }

    let item = null;
    let foundAt = -1;
    for (let i = 0; i < 40; i++) {
        await sleep(50);
        item = findOriginalMenuItem();
        if (i === 0 || i === 2 || i === 4 || i === 9 || i === 19 || i === 39) {
            log('fetch: поллинг i=' + i + ' aria-expanded=' + moreBtn.getAttribute('aria-expanded') + ' item=' + (item ? item.tagName : 'null'));
        }
        if (item) {
            foundAt = i;
            break;
        }
    }
    log('fetch: конец поллинга, foundAt=' + foundAt + ' (~' + (foundAt * 50) + 'мс)');

    let url = '';
    if (item) {
        const tag = item.tagName.toLowerCase();
        log('fetch: пункт | tag=' + tag + ' | class=' + item.className + ' | href=' + item.getAttribute('href') + ' | data-href=' + item.getAttribute('data-href'));
        log('fetch: пункт outerHTML:', (item.outerHTML || '').substring(0, 700));
        if (tag === 'a' && item.href) {
            url = item.href;
        } else {
            const inner = item.querySelector('a[href]');
            if (inner) {
                url = inner.href;
                log('fetch: href из вложенного a:', url);
            } else {
                url = item.getAttribute('data-href') || '';
                log('fetch: href из data-href:', url);
            }
        }
        log('fetch: итоговый url:', url || '(пусто)');
    } else {
        logErr('fetch: пункт «Открыть оригинал» не найден за 2000мс');
        const menuLike = document.querySelectorAll('[role="menu"], [class*="Popover"], [class*="Menu"]');
        logErr('fetch: похожих попапов в DOM:', menuLike.length);
    }

    closeMoreMenu(moreBtn);
    log('fetch: после закрытия aria-expanded:', moreBtn.getAttribute('aria-expanded'));
    return url;
}

async function getOriginalPhotoUrl() {
    const src = getCurrentImgSrc();
    log('getOriginalPhotoUrl: текущий src:', src);
    if (!src) {
        logErr('getOriginalPhotoUrl: img не найден');
        return '';
    }

    if (cachedOriginal.key === src && cachedOriginal.url) {
        log('getOriginalPhotoUrl: из кэша:', cachedOriginal.url);
        return cachedOriginal.url;
    }

    const original = await fetchOriginalFromMenu();
    if (original) {
        cachedOriginal = { key: src, url: original };
        log('getOriginalPhotoUrl: ОРИГИНАЛ из меню:', original);
        return original;
    }

    // Запасной путь: тот же файл с cs = максимальный размер из списка as=
    const upgraded = buildUpgradedUrl(src);
    if (upgraded && upgraded !== src) {
        log('getOriginalPhotoUrl: меню не дало ссылку, пробую cs=max:', upgraded);
        const ok = await probeImage(upgraded);
        if (ok) {
            cachedOriginal = { key: src, url: upgraded };
            log('getOriginalPhotoUrl: ОРИГИНАЛ по cs=max:', upgraded);
            return upgraded;
        }
        logErr('getOriginalPhotoUrl: cs=max не загрузился');
    } else {
        log('getOriginalPhotoUrl: buildUpgradedUrl не дал нового URL');
    }

    logErr('getOriginalPhotoUrl: ФОЛБЭК на src (ресайз):', src);
    return src;
}

// Строит URL того же файла с cs = самая большая ширина из списка as= (cs=Wx0)
function buildUpgradedUrl(src) {
    const m = src.match(/[?&]as=([^&]+)/);
    if (!m) {
        log('buildUpgradedUrl: параметр as не найден');
        return '';
    }

    const list = decodeURIComponent(m[1]).split(',');
    let maxW = 0;
    let maxH = 0;
    let maxArea = 0;
    for (let i = 0; i < list.length; i++) {
        const parts = list[i].split('x');
        const w = parseInt(parts[0], 10);
        const h = parseInt(parts[1], 10);
        if (!w || !h) continue;
        if (w * h > maxArea) {
            maxArea = w * h;
            maxW = w;
            maxH = h;
        }
    }
    if (!maxW) {
        log('buildUpgradedUrl: не разобрал размеры as=', m[1]);
        return '';
    }

    const csValue = maxW + 'x0';
    let out;
    if (/[?&]cs=[^&]*/.test(src)) {
        out = src.replace(/([?&]cs=)[^&]*/, '$1' + csValue);
    } else {
        out = src + '&cs=' + csValue;
    }
    log('buildUpgradedUrl: max из as = ' + maxW + 'x' + maxH + ' → cs=' + csValue);
    return out;
}

function probeImage(url) {
    return new Promise(function(resolve) {
        const img = new Image();
        let done = false;
        const timer = setTimeout(function() {
            if (!done) {
                done = true;
                logErr('probeImage: таймаут');
                resolve(false);
            }
        }, 3000);
        img.onload = function() {
            if (done) return;
            done = true;
            clearTimeout(timer);
            log('probeImage: ok, naturalWidth=' + img.naturalWidth + ' naturalHeight=' + img.naturalHeight);
            resolve(true);
        };
        img.onerror = function() {
            if (done) return;
            done = true;
            clearTimeout(timer);
            logErr('probeImage: ошибка загрузки', url);
            resolve(false);
        };
        img.src = url;
    });
}

// Функция для открытия фото в новой вкладке
async function openPhotoInNewTab() {
    log('openPhotoInNewTab: вызов');

    const link = await getOriginalPhotoUrl();
    if (!link) {
        logErr('openPhotoInNewTab: ссылка пустая, вкладка не открывается');
        showToast('Изображение не найдено ❌');
        return;
    }

    log('openPhotoInNewTab: открываю в новой вкладке:', link);
    try {
        GM_openInTab(link, true);
        log('openPhotoInNewTab: GM_openInTab выполнен');
    } catch (err) {
        logErr('openPhotoInNewTab: ошибка GM_openInTab:', err);
        showToast('Ошибка открытия ❌', 2000);
    }
}

// Функция для получения даты и времени в формате 7_52__07_07_2026
function getDateTime() {
    const now = new Date();
    const hours = now.getHours();
    const minutes = now.getMinutes();
    const day = String(now.getDate()).padStart(2, '0');
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const year = now.getFullYear();

    return hours + '_' + minutes + '__' + day + '_' + month + '_' + year;
}

// Функция для получения расширения файла
function getFileExtension(url) {
    const match = url.match(/\.(jpg|jpeg|png|gif|webp|bmp|svg|ico|tiff?)/i);
    if (match) {
        return match[1].toLowerCase();
    }
    const extMatch = url.match(/[?&]ext=([a-z0-9]+)/i);
    if (extMatch) {
        return extMatch[1].toLowerCase();
    }
    return 'jpg';
}

// Функция для скачивания фото (Ctrl+Q)
async function downloadPhoto() {
    log('downloadPhoto: вызов');

    const link = await getOriginalPhotoUrl();
    if (!link) {
        logErr('downloadPhoto: ссылка пустая');
        showToast('Изображение не найдено ❌');
        return;
    }

    let fname = link.match(/[\w_.-]*?(?=\?)|[\w_.-]*$/);
    if (fname) {
        fname = fname[0];
        fname = fname.replace(/\.[^.]+$/, '');

        if (fname.length > 12) {
            fname = fname.substring(0, 12);
        }

        const extension = getFileExtension(link);
        const dateTime = getDateTime();
        const fullName = 'vk_' + fname + '_' + dateTime + '.' + extension;

        log('downloadPhoto: имя файла:', fullName);
        log('downloadPhoto: URL:', link);

        try {
            GM_download({
                url: link,
                name: fullName,
                saveAs: false,
                onload: function() {
                    log('downloadPhoto: сохранено успешно');
                    showToast('Сохранено! ✅');
                },
                onerror: function(error) {
                    logErr('downloadPhoto: ошибка скачивания:', error);
                    showToast('Ошибка сохранения ❌', 2000);
                }
            });
            log('downloadPhoto: GM_download запущен');
        } catch (err) {
            logErr('downloadPhoto: ошибка GM_download:', err);
            showToast('Ошибка сохранения ❌', 2000);
        }
    } else {
        logErr('downloadPhoto: не удалось разобрать имя файла из URL');
        showToast('Ссылка не найдена ❌');
    }
}

// Стиль ссылок берём с соседней кнопки-ссылки (адаптация к теме)
function getLinkStyle(group) {
    const ref = group.querySelector('button span[title]') || group.querySelector('button');
    if (!ref) {
        return { color: '#5181b8', fontSize: '13px', fontFamily: 'Arial, sans-serif', fontWeight: '500' };
    }
    const cs = window.getComputedStyle(ref);
    return {
        color: cs.color,
        fontSize: cs.fontSize,
        fontFamily: cs.fontFamily,
        fontWeight: cs.fontWeight
    };
}

function createActionLink(className, text, style, onClick) {
    const link = document.createElement('a');
    link.className = className;
    link.textContent = text;
    link.href = '#';
    link.style.cssText = [
        'display: inline-flex;',
        'align-items: center;',
        'margin-left: 0px;',
        'padding: 4px 10px;',
        'border-radius: 8px;',
        'background: rgba(109, 127, 150, 0.14);',
        'color: ' + style.color + ';',
        'text-decoration: none;',
        'cursor: pointer;',
        'font-size: ' + style.fontSize + ';',
        'font-family: ' + style.fontFamily + ';',
        'font-weight: ' + style.fontWeight + ';'
    ].join(' ');

    link.addEventListener('mouseenter', function() {
        this.style.textDecoration = 'underline';
        this.style.background = 'rgba(109, 127, 150, 0.24)';
    });
    link.addEventListener('mouseleave', function() {
        this.style.textDecoration = 'none';
        this.style.background = 'rgba(109, 127, 150, 0.14)';
    });

    link.addEventListener('click', function(e) {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        onClick('клик', e);
    });

    // средняя кнопка мыши: браузер шлёт auxclick, а не click
    link.addEventListener('auxclick', function(e) {
        if (e.button !== 1) return;
        e.preventDefault();
        e.stopPropagation();
        onClick('клик средней кнопкой', e);
    });

    return link;
}

// Удаляет кнопку «Ещё» (вместе с её обёрткой-контейнером)
function removeMoreButton() {
    const moreButton = findMoreButton();
    if (!moreButton) {
        log('removeMoreButton: кнопка «Ещё» не найдена');
        return;
    }

    const wrapper = moreButton.parentElement;
    if (wrapper && wrapper.children.length === 1 && wrapper !== document.body) {
        wrapper.remove();
    } else {
        moreButton.remove();
    }
    log('removeMoreButton: кнопка «Ещё» удалена');
}

// Скрывает кнопку «Ещё» без удаления из DOM (нужна для эмуляции hover)
function hideMoreButton() {
    const moreButton = findMoreButton();
    if (!moreButton) {
        log('hideMoreButton: кнопка «Ещё» не найдена');
        return;
    }

    const r = moreButton.getBoundingClientRect();
    moreButton.style.opacity = '0';
    moreButton.style.pointerEvents = 'none';

    const wrapper = moreButton.parentElement;
    if (wrapper && wrapper.children.length === 1 && wrapper !== document.body) {
        wrapper.style.width = '0px';
        wrapper.style.minWidth = '0px';
        wrapper.style.overflow = 'hidden';
        log('hideMoreButton: обёртка «Ещё» сжата до 0 | rect кнопки:', r.left, r.top, r.width, r.height);
    } else {
        moreButton.style.width = '0px';
        moreButton.style.minWidth = '0px';
        moreButton.style.overflow = 'hidden';
        log('hideMoreButton: кнопка «Ещё» сжата | rect:', r.left, r.top, r.width, r.height);
    }
}

// Функция добавления ссылок
function addLinks() {
    if (!isViewerOpen()) {
        log('addLinks: просмотрщик не открыт, выход');
        return;
    }

    const moreButton = findMoreButton();
    let group = null;

    if (moreButton) {
        const wrapper = moreButton.parentElement;
        group = wrapper ? wrapper.parentElement : null;
    } else {
        const existing = document.querySelector('.my-save-link');
        if (existing) {
            log('addLinks: ссылки уже добавлены');
            return;
        }
    }

    if (!group) {
        logErr('addLinks: группа кнопок действий не найдена, ссылки не добавлены');
        return;
    }

    if (group.querySelector('.my-save-link')) {
        log('addLinks: ссылки уже добавлены');
        return;
    }

    const style = getLinkStyle(group);
    style.color = '#5181b8';
    log('addLinks: стиль ссылок:', style);

    if (REMOVE_MORE_BUTTON) {
        removeMoreButton();
    } else {
        hideMoreButton();
    }

    // === РАЗДЕЛИТЕЛЬ ===
    function makeDivider() {
        const divider = document.createElement('span');
        divider.className = 'divider my-divider';
        divider.style.cssText = [
            'display: inline-block;',
            'width: 1px;',
            'height: 12px;',
            'margin: 0 8px;',
            'background: ' + style.color + ';',
            'opacity: 0.24;',
            'align-self: center;'
        ].join(' ');
        return divider;
    }

    // === ССЫЛКА "Save" (первая) ===
    const groupDisplay = window.getComputedStyle(group).display;
    log('addLinks: display группы:', groupDisplay);
    if (groupDisplay.indexOf('flex') === -1) {
        group.style.display = 'flex';
        group.style.alignItems = 'center';
    }

    const beforeDivider = makeDivider();
    beforeDivider.style.marginLeft = 'auto';
    group.appendChild(beforeDivider);
    const saveLink = createActionLink('my-save-link', 'Save', style, function(kind, e) {
        log('Клик (' + kind + ') по ссылке «Save»');
        downloadPhoto();
    });
    group.appendChild(saveLink);
    log('addLinks: ссылка «Save» добавлена');

    // === ССЫЛКА "Open" (вторая) ===
    const openLink = createActionLink('my-open-link', 'Open', style, function(kind, e) {
        log('Клик (' + kind + ') по ссылке «Open»');
        openPhotoInNewTab();
    });
    group.appendChild(openLink);
    log('addLinks: ссылка «Open» добавлена');

    log('Links added successfully!');
}

// Функция переименования названия альбома
function renameAlbum() {
    const root = getViewerRoot();
    const albumLink = root.querySelector('a[href^="/album-"]');
    if (!albumLink) return;

    const titled = albumLink.querySelector('span[title]');
    const target = titled || albumLink;
    // важно: не переписывать текст, если он уже нужный — иначе MutationObserver зациклится
    if (target.textContent !== 'Фотографии на стене') {
        target.textContent = 'Фотографии на стене';
    }
}

// Основная функция, вызываемая при открытии фото
function onPhotoViewOpened() {
    addLinks();
    renameAlbum();
}

// Наблюдатель за изменениями DOM
function setupObserver() {
    let timeoutId = null;

    const observer = new MutationObserver(function() {
        if (isViewerOpen()) {
            if (timeoutId) {
                clearTimeout(timeoutId);
            }
            timeoutId = setTimeout(function() {
                onPhotoViewOpened();
                timeoutId = null;
            }, 200);
        }
    });

    observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: false
    });

    log('Observer: запущен');
    return observer;
}

function init() {
    log('init: старт');

    setTimeout(function() {
        if (isViewerOpen()) {
            log('init: просмотрщик уже открыт, обрабатываю');
            onPhotoViewOpened();
        } else {
            log('init: просмотрщик не найден, жду наблюдателя');
        }
    }, 200);

    const observer = setupObserver();

    window.addEventListener('beforeunload', function() {
        log('beforeunload: отключаю наблюдатель');
        observer.disconnect();
    });
}

// Запускаем при загрузке (или сразу, если load уже прошёл)
if (document.readyState === 'complete') {
    init();
} else {
    window.addEventListener('load', init);
}

// Горячие клавиши
window.addEventListener('keydown', function(e) {
    if (e.keyCode !== 81) return; // только Q, чтобы не заспамить лог

    const target = e.target;
    const tag = target && target.tagName ? target.tagName.toLowerCase() : '';
    const type = target && target.getAttribute ? target.getAttribute('type') : null;
    const editable = !!(target && target.isContentEditable);

    log('keydown Q:', { tag: tag, type: type, ctrl: e.ctrlKey, shift: e.shiftKey, editable: editable });

    if (!editable && type != 'text' && tag != 'textarea') {
        // Ctrl+Q - скачивает фото
        if (e.ctrlKey && e.keyCode == 81) {
            log('Хоткей Ctrl+Q');
            e.preventDefault();
            downloadPhoto();
        }

        // Shift+Q - открывает фото в новой вкладке
        if (e.shiftKey && e.keyCode == 81) {
            log('Хоткей Shift+Q');
            e.preventDefault();
            openPhotoInNewTab();
        }
    } else {
        log('keydown Q: игнорирую — фокус в поле ввода');
    }
}, false);
