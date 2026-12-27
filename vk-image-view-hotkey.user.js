// ==UserScript==
// @name         VK Image View Hotkey
// @namespace    https://github.com/KasQad/
// @version      1.12.7
// @description  VK photo viewer: open or save the original photo by hotkey (configurable) or panel links
// @author       KasQad
// @homepageURL  https://github.com/KasQad/VK-Image-View-Hotkey
// @supportURL   https://github.com/KasQad/VK-Image-View-Hotkey/issues
// @updateURL    https://raw.githubusercontent.com/KasQad/VK-Image-View-Hotkey/main/vk-image-view-hotkey.user.js
// @downloadURL  https://raw.githubusercontent.com/KasQad/VK-Image-View-Hotkey/main/vk-image-view-hotkey.user.js
// @match        https://vk.com/*
// @match        https://vk.ru/*
// @grant        GM_openInTab
// @grant        GM_download
// @grant        GM_info
// ==/UserScript==

// === ЛОГИРОВАНИЕ (только ошибки, с версией скрипта) ===
const SCRIPT_VERSION = (typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.version) ? GM_info.script.version : '?';

function logErr(...args) {
    console.error('[VK-Hotkey v' + SCRIPT_VERSION + ']', ...args);
}

// === КОНСТАНТЫ ===
const TOAST_SHOW_DURATION = 100;    // 0.1с - появление
const TOAST_DISPLAY_DURATION = 1000; // 1с - отображение
const TOAST_HIDE_DURATION = 300;    // 0.3с - исчезновение

// Селекторы (data-атрибуты и ARIA, не хэш-классы)
const SEL_VIEWER = '[data-photo-viewer-current="photo"]';
const SEL_DIALOG = '[role="dialog"][aria-modal="true"], [role="dialog"]';

// === ГОРЯЧИЕ КЛАВИШИ (менять здесь) ===
// code — физическая клавиша (e.code), от раскладки не зависит: русская «й» = KeyQ.
// Модификаторы: ctrl, shift, alt — true/false; в сочетании должно совпасть всё точно
// (Ctrl+Shift+Q не сработает на Ctrl+Q).
// Примеры code:
//   Буквы:   KeyQ, KeyW, KeyS, KeyO, KeyF, KeyZ
//   Цифры:   Digit1..Digit9, Digit0
//   Стрелки: ArrowUp, ArrowDown, ArrowLeft, ArrowRight
//   Нампад:  Numpad0..Numpad9, NumpadAdd, NumpadSubtract, NumpadMultiply, NumpadDivide, NumpadDecimal, NumpadEnter
//   Функц.:  F1..F12
//   Прочие:  Tab, Enter, Space, Backspace, Insert, Delete, Home, End, PageUp, PageDown
//   Знаки:   Minus, Equal, BracketLeft, BracketRight, Backslash, Semicolon, Quote, Comma, Period, Slash
// Примеры сочетаний:
//   Shift+O:  { code: 'KeyO', ctrl: false, shift: true,  alt: false }
//   Ctrl+Shift+S: { code: 'KeyS', ctrl: true, shift: true, alt: false }
//   Alt+ArrowDown: { code: 'ArrowDown', ctrl: false, shift: false, alt: true }
//   NumpadAdd без модификаторов: { code: 'NumpadAdd', ctrl: false, shift: false, alt: false }
const HOTKEY_SAVE = { code: 'KeyQ', ctrl: true, shift: false, alt: false };   // скачать (сейчас Ctrl+Q)
const HOTKEY_OPEN = { code: 'KeyQ', ctrl: false, shift: true, alt: false };   // открыть в новой вкладке (сейчас Shift+Q)

function isHotkeyMatch(e, hotkey) {
    if (e.code !== hotkey.code) return false;
    if (e.ctrlKey !== !!hotkey.ctrl) return false;
    if (e.shiftKey !== !!hotkey.shift) return false;
    if (e.altKey !== !!hotkey.alt) return false;
    if (e.metaKey) return false;
    return true;
}

// Подпись сочетания для кнопок Save/Open: { code: 'KeyQ', ctrl: true, ... } -> 'Ctrl+Q'
function formatHotkeyLabel(hotkey) {
    const parts = [];
    if (hotkey.ctrl) parts.push('Ctrl');
    if (hotkey.shift) parts.push('Shift');
    if (hotkey.alt) parts.push('Alt');
    const keyNames = {
        ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
        Space: 'Space', Tab: 'Tab', Enter: 'Enter', Backspace: 'Backspace',
        Delete: 'Del', Insert: 'Ins', PageUp: 'PgUp', PageDown: 'PgDn',
        Home: 'Home', End: 'End', Escape: 'Esc',
        NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *',
        NumpadDivide: 'Num /', NumpadDecimal: 'Num .', NumpadEnter: 'Num Enter'
    };
    let key = hotkey.code;
    if (keyNames[key]) key = keyNames[key];
    else if (key.indexOf('Key') === 0) key = key.slice(3);
    else if (key.indexOf('Digit') === 0) key = key.slice(5);
    else if (key.indexOf('Numpad') === 0) key = 'Num ' + key.slice(6);
    parts.push(key);
    return parts.join('+');
}

// === TOAST УВЕДОМЛЕНИЕ ===
function showToast(message, duration) {
    if (duration === undefined) duration = TOAST_DISPLAY_DURATION;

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
    // Берём диалог, в котором реально лежит текущее фото: после прокрутки ленты
    // в DOM остаются старые/скрытые диалоги, и первый querySelector мог попасть не в тот
    const photo = document.querySelector(SEL_VIEWER);
    if (photo) {
        const activeDialog = photo.closest(SEL_DIALOG);
        if (activeDialog) return activeDialog;
    }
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
// Источник — пункт «Открыть оригинал» в меню «Ещё» (открывается наведением).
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

function makeMouseInit(el) {
    const r = el.getBoundingClientRect();
    const x = Math.round(r.left + r.width / 2);
    const y = Math.round(r.top + r.height / 2);
    // ВАЖНО: view: window НЕ передавать — в песочнице Tampermonkey window-прокси,
    // конструктор PointerEvent/MouseEvent падает с "Failed to convert value to 'Window'"
    return {
        bubbles: true, cancelable: true, composed: true, button: 0,
        clientX: x, clientY: y,
        pointerId: 1, pointerType: 'mouse', isPrimary: true, width: 1, height: 1
    };
}

function dispatchMouse(target, Ctor, type, init) {
    try {
        target.dispatchEvent(new Ctor(type, init));
        return true;
    } catch (err) {
        logErr('событие ' + type + ':', err);
        return false;
    }
}

// Эмуляция НАВЕДЕНИЯ (меню «Ещё» у VK открывается на hover, клик не нужен)
function fireHoverSequence(el) {
    const init = makeMouseInit(el);
    const events = [
        [PointerEvent, 'pointerover'], [PointerEvent, 'pointerenter'],
        [MouseEvent, 'mouseover'], [MouseEvent, 'mouseenter'],
        [PointerEvent, 'pointermove'], [MouseEvent, 'mousemove']
    ];
    let ok = true;
    for (let i = 0; i < events.length; i++) {
        if (!dispatchMouse(el, events[i][0], events[i][1], init)) ok = false;
    }
    return ok;
}

// Увод курсора с кнопки (закрытие hover-меню)
function fireHoverAway(el) {
    const init = makeMouseInit(el);
    const events = [
        [PointerEvent, 'pointerout'], [PointerEvent, 'pointerleave'],
        [MouseEvent, 'mouseout'], [MouseEvent, 'mouseleave']
    ];
    for (let i = 0; i < events.length; i++) {
        dispatchMouse(el, events[i][0], events[i][1], init);
    }
    const far = Object.assign({}, init, { clientX: 1, clientY: 1 });
    dispatchMouse(document.body, PointerEvent, 'pointermove', far);
    dispatchMouse(document.body, MouseEvent, 'mousemove', far);
}

async function fetchOriginalFromMenu() {
    const moreBtn = findMoreButton();
    if (!moreBtn) {
        logErr('fetch: кнопка «Ещё» не найдена');
        return '';
    }

    if (!fireHoverSequence(moreBtn)) {
        logErr('fetch: события наведения не отправились, меню не жду');
        return '';
    }

    let item = null;
    for (let i = 0; i < 80; i++) {
        await sleep(25);
        item = findOriginalMenuItem();
        if (item) break;
    }

    let url = '';
    if (item) {
        const tag = item.tagName.toLowerCase();
        if (tag === 'a' && item.href) {
            url = item.href;
        } else {
            const inner = item.querySelector('a[href]');
            url = inner ? inner.href : (item.getAttribute('data-href') || '');
        }
        if (!url) {
            logErr('fetch: у пункта меню нет ссылки | tag=' + tag + ' | outerHTML:', (item.outerHTML || '').substring(0, 700));
        }
    } else {
        logErr('fetch: пункт «Открыть оригинал» не найден за 2000мс');
        const menuLike = document.querySelectorAll('[role="menu"], [class*="Popover"], [class*="Menu"]');
        logErr('fetch: похожих попапов в DOM:', menuLike.length);
    }

    if (moreBtn.isConnected) {
        fireHoverAway(moreBtn);
    }
    if (moreBtn.getAttribute('aria-expanded') === 'true') {
        document.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true
        }));
    }
    return url;
}

async function getOriginalPhotoUrl() {
    const src = getCurrentImgSrc();
    if (!src) {
        logErr('getOriginalPhotoUrl: img не найден');
        return '';
    }

    if (cachedOriginal.key === src && cachedOriginal.url) {
        return cachedOriginal.url;
    }

    const original = await fetchOriginalFromMenu();
    if (original) {
        cachedOriginal = { key: src, url: original };
        return original;
    }

    logErr('getOriginalPhotoUrl: ФОЛБЭК на src (ресайз):', src);
    return src;
}

// Функция для открытия фото в новой вкладке
async function openPhotoInNewTab() {
    const link = await getOriginalPhotoUrl();
    if (!link) {
        logErr('openPhotoInNewTab: ссылка пустая, вкладка не открывается');
        showToast('Изображение не найдено ❌');
        return;
    }

    try {
        GM_openInTab(link, true);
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

        try {
            GM_download({
                url: link,
                name: fullName,
                saveAs: false,
                onload: function() {
                    showToast('Сохранено! ✅');
                },
                onerror: function(error) {
                    logErr('downloadPhoto: ошибка скачивания:', error);
                    showToast('Ошибка сохранения ❌', 2000);
                }
            });
        } catch (err) {
            logErr('downloadPhoto: ошибка GM_download:', err);
            showToast('Ошибка сохранения ❌', 2000);
        }
    } else {
        logErr('downloadPhoto: не удалось разобрать имя файла из URL');
        showToast('Ссылка не найдена ❌');
    }
}

// Размер шрифта ссылки берём с соседней кнопки панели (адаптация к масштабу VK)
function getFontSize(group) {
    const ref = group.querySelector('button span[title]') || group.querySelector('button');
    if (!ref) return '13px';
    return window.getComputedStyle(ref).fontSize || '13px';
}

function createActionLink(className, text, hint, fontSize, onClick) {
    const link = document.createElement('a');
    link.className = className;
    link.href = '#';
    link.style.cssText = [
        'display: inline-flex;',
        'flex-direction: column;',
        'align-items: center;',
        'justify-content: center;',
        'line-height: 1.1;',
        'margin-left: 0px;',
        'padding: 3px 10px;',
        'border-radius: 8px;',
        'background: rgba(109, 127, 150, 0.14);',
        'color: #5181b8;',
        'text-decoration: none;',
        'cursor: pointer;',
        'font-size: ' + fontSize + ';'
    ].join(' ');

    const main = document.createElement('span');
    main.className = 'my-link-main';
    main.textContent = text;
    link.appendChild(main);

    if (hint) {
        const hintEl = document.createElement('span');
        hintEl.className = 'my-link-hint';
        hintEl.textContent = hint;
        hintEl.style.cssText = [
            'font-size: 0.78em;',
            'color: #818c99;',
            'white-space: nowrap;'
        ].join(' ');
        link.appendChild(hintEl);
    }

    link.addEventListener('mouseenter', function() {
        main.style.textDecoration = 'underline';
        this.style.background = 'rgba(109, 127, 150, 0.24)';
    });
    link.addEventListener('mouseleave', function() {
        main.style.textDecoration = 'none';
        this.style.background = 'rgba(109, 127, 150, 0.14)';
    });

    link.addEventListener('click', function(e) {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        onClick();
    });

    // средняя кнопка мыши: браузер шлёт auxclick, а не click
    link.addEventListener('auxclick', function(e) {
        if (e.button !== 1) return;
        e.preventDefault();
        e.stopPropagation();
        onClick();
    });

    return link;
}

// Функция добавления ссылок
function addLinks(attempt) {
    if (attempt === undefined) attempt = 1;
    if (!isViewerOpen()) {
        return;
    }

    if (document.querySelector('.my-save-link')) {
        return;
    }

    const moreButton = findMoreButton();
    let group = null;

    if (moreButton) {
        const wrapper = moreButton.parentElement;
        group = wrapper ? wrapper.parentElement : null;
    }

    if (!moreButton || !group) {
        if (attempt < 3) {
            setTimeout(function() {
                addLinks(attempt + 1);
            }, 150);
            return;
        }
        if (!moreButton) {
            logErr('addLinks: кнопка «Ещё» не найдена');
        } else {
            logErr('addLinks: группа кнопок действий не найдена');
        }
        return;
    }

    const fontSize = getFontSize(group);

    // === ССЫЛКА "Save" (первая) ===
    const groupDisplay = window.getComputedStyle(group).display;
    if (groupDisplay.indexOf('flex') === -1) {
        group.style.display = 'flex';
        group.style.alignItems = 'center';
    }

    const saveLink = createActionLink('my-save-link', 'Save', formatHotkeyLabel(HOTKEY_SAVE), fontSize, function() {
        downloadPhoto();
    });
    saveLink.style.marginLeft = 'auto';
    group.appendChild(saveLink);

    // === ССЫЛКА "Open" (вторая) ===
    const openLink = createActionLink('my-open-link', 'Open', formatHotkeyLabel(HOTKEY_OPEN), fontSize, function() {
        openPhotoInNewTab();
    });
    group.appendChild(openLink);
    setMarker('links');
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
                addLinks();
                timeoutId = null;
            }, 200);
        }
    });

    observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: false
    });
}

// Метка для диагностики: в консоли document.documentElement.getAttribute('data-vk-hotkey')
// loaded — скрипт запущен, init — наблюдатель запущен, links — кнопки добавлены
function setMarker(value) {
    const root = document.documentElement;
    if (root) root.setAttribute('data-vk-hotkey', value + ' v' + SCRIPT_VERSION);
}

function init() {
    setMarker('init');
    if (isViewerOpen()) {
        addLinks();
    }
    setupObserver();
}

setMarker('loaded');

// Запускаем сразу, как только есть body: на холодной загрузке VK событие load может затянуться
if (document.body) {
    init();
} else {
    document.addEventListener('DOMContentLoaded', init);
}

// Горячие клавиши (настройка в константах HOTKEY_SAVE / HOTKEY_OPEN выше)
window.addEventListener('keydown', function(e) {
    const saveMatch = isHotkeyMatch(e, HOTKEY_SAVE);
    const openMatch = isHotkeyMatch(e, HOTKEY_OPEN);
    if (!saveMatch && !openMatch) return;

    const target = e.target;
    const tag = target && target.tagName ? target.tagName.toLowerCase() : '';
    const type = target && target.getAttribute ? target.getAttribute('type') : null;
    const editable = !!(target && target.isContentEditable);

    if (!editable && type != 'text' && tag != 'textarea') {
        if (saveMatch) {
            e.preventDefault();
            downloadPhoto();
            return;
        }
        if (openMatch) {
            e.preventDefault();
            openPhotoInNewTab();
        }
    }
}, false);
