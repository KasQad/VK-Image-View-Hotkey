# AGENTS.md — заметки для ИИ-агентов

Tampermonkey-скрипт для VK: сохранение фото и открытие оригинала в новой вкладке.

## ПРАВИЛА КОДА (обязательно)
- В JS только прямые кавычки: ' и ". Запрещены косые/обратные кавычки (backticks), шаблонные строки, «ёлочки»/лапки в коде.
- Строки собирать конкатенацией через +, без шаблонных литералов.
- Исходник живёт в ОДНОМ файле `vk-image-view-hotkey.user.js`. Править на месте; версионные копии не создавать.
- Репозиторий: https://github.com/KasQad/VK-Image-View-Hotkey (ветка main). В шапке @updateURL/@downloadURL на raw main этого файла — Tampermonkey автоматически подтягивает обновления; для обновления достаточно поднять @version и запушить. Агент сам коммитит и пушит после правок.
- Версия фиксируется только в шапке @version.
- Логи: в скрипте только logErr() (console.error с префиксом [VK-Hotkey vX.Y.Z]); обычные логи удалены в v1.11.8, консоль молчит при нормальной работе. При отладке временно добавлять логи, в релиз не оставлять.
- Легенда «теория» = read-only; «сделай/делай» = реализовывать.

## АРХИТЕКТУРА (v1.12.7)
- Шапка: @match vk.com и vk.ru, @grant GM_openInTab, GM_download, GM_info, @homepageURL/@supportURL/@updateURL/@downloadURL (GitHub raw). SCRIPT_VERSION берётся из GM_info.script.version; logErr печатает префикс «[VK-Hotkey v<версия>]», setMarker пишет data-vk-hotkey = «<состояние> v<версия>».
- Константы TOAST_* (показ/удержание/скрытие), showToast(msg, duration).
- SEL_VIEWER = '[data-photo-viewer-current="photo"]' — открыт ли просмотрщик и контейнер текущего фото.
- SEL_DIALOG = '[role="dialog"][aria-modal="true"], [role="dialog"]' — корень модалки. getViewerRoot(): ближайший диалог к активному SEL_VIEWER (photo.closest(SEL_DIALOG)), фолбэк — первый диалог/document. НЕ брать первый querySelector(SEL_DIALOG): после быстрой прокрутки ленты в DOM остаются старые/скрытые диалоги, «Ещё» ищется не в том и кнопки пропадают до перезагрузки (баг v1.12.3).
- getOriginalPhotoUrl(): async. Кэш cachedOriginal {key: img.src, url}. Порядок: кэш → fetchOriginalFromMenu() (hover) → фолбэк img.src (лог «ФОЛБЭК на src»). В v1.12.0 удалены buildUpgradedUrl/probeImage (cs=max) — оригинал берём только из меню.
- fetchOriginalFromMenu(): findMoreButton() → fireHoverSequence(moreBtn) → поллинг 80×25мс findOriginalMenuItem() (a[href]/[role=menuitem]/[role=option]/button с textContent.trim() === «Открыть оригинал», вне SEL_VIEWER) → item.href / вложенный a / data-href → увод курсора fireHoverAway + Escape если aria-expanded=true.
- ЭТО НЕ КЛИК: меню «Ещё» у VK открывается на НАВЕДЕНИЕ (hover); синтетический click()/mousedown не работают (проверено). fireHoverSequence: pointerover, pointerenter, mouseover, mouseenter, pointermove, mousemove с координатами центра rect. fireHoverAway: pointerout/leave, mouseout/leave + move на body (1,1).
- ПЕСОЧНИЦА TM: в PointerEvent/MouseEvent НЕ передавать view: window — window в sandbox это прокси, конструктор бросает "Failed to convert value to 'Window'". Без view всё создаётся; при ошибке события fireHoverSequence возвращает false и поллинг пропускается.
- ОТКАЧЕНО (v1.11 план Б): перехват реального клика по «Ещё» + GM_openInTab — пользователь отверг, не возвращать без просьбы.
- openPhotoInNewTab() и downloadPhoto() — async (await getOriginalPhotoUrl()); openPhotoInNewTab: GM_openInTab(link, true).
- Кэшируется только оригинал, ключом служит текущий img.src: перелистывание фото в SPA-вьюере меняет src → кэш сам инвалидируется.
- downloadPhoto(): имя vk_<префикс до 12 симв.>_<H_M__DD_MM_YYYY>.<ext>, GM_download saveAs:false, тосты.
- getDateTime(): H_M__DD_MM_YYYY; getFileExtension(): расширение из URL или 'jpg'.
- findMoreButton(): button, у которой span[title] == «Ещё» (или textContent == «Ещё»), вне SEL_VIEWER, в пределах диалога. Кнопку «Ещё» не удаляем и не скрываем — она нужна для hover-меню.
- getFontSize(group): fontSize с соседней button span[title] («Поделиться»); цвет ссылок захардкожен #5181b8, скруглённая подложка rgba(109,127,150,0.14), hover 0.24, padding 3px 10px, border-radius 8px. createActionLink(className, text, hint, fontSize, onClick): две строки — span.my-link-main (text) и span.my-link-hint (hint, 0.78em, #818c99), flex column, line-height 1.1, hover подчёркивает только main; click (button 0) и auxclick (button 1) → onClick(). Подпись hint = formatHotkeyLabel(HOTKEY_SAVE/HOTKEY_OPEN) ('Ctrl+Q', 'Shift+Q', 'Alt+↓', 'Num +'), строится из тех же констант.
- addLinks(attempt): если просмотрщик не открыт или .my-save-link уже есть — выход; группа = parent[parent[«Ещё»]]; если группы нет — до 3 попыток с шагом 150мс (панель может ещё не отрисоваться при открытии вьюера), logErr только после 3-й неудачи; если группа не flex — display:flex/alignItems:center; вставляет Save (.my-save-link) с marginLeft:auto (прижатие вправо) и Open (.my-open-link), разделителей нет.
- setupObserver(): MutationObserver на body (childList+subtree), дебаунс 200мс; срабатывает только когда isViewerOpen(); вызывает addLinks(). beforeunload-отключение убрано в v1.12.0.
- init(): setMarker('init'), если вьюер уже открыт — addLinks(); затем setupObserver(). Запуск сразу как есть document.body (или на DOMContentLoaded), НЕ на window.load — на холодной загрузке VK load может затянуться и кнопки не появляются до перезагрузки (баг v1.12.2).
- setMarker(value): пишет data-vk-hotkey на documentElement — диагностика без логов: в консоли document.documentElement.getAttribute('data-vk-hotkey') → 'loaded' (скрипт запущен) / 'init' (наблюдатель запущен) / 'links' (кнопки добавлены).
- keydown: клавиши задаются константами HOTKEY_SAVE и HOTKEY_OPEN (вверху, после SEL_*) в формате { code: 'KeyQ', ctrl: true, shift: false, alt: false }; сравнение через isHotkeyMatch() по e.code (физическая клавиша, не зависит от раскладки) + строгое совпадение ctrl/shift/alt, meta должен быть false. Дефолт: Ctrl+Q = скачать, Shift+Q = открыть (Ctrl+Shift+Q больше не срабатывает на оба). В комментах у констант — примеры кодов (буквы, цифры, стрелки, нампад, F1–F12, Tab/Enter/Space и др.) и сочетаний. Игнорировать при фокусе в contenteditable / input[type=text] / textarea.

## ЛОВУШКИ / ВАЖНО
- Классы VKUI хэшированные и меняются между сборками (_6eU8uS, ZjZOwx, KZwoBh, PhotoViewerModal__frame--EO4Ry). Опираться ТОЛЬКО на: data-* атрибуты, role/aria-*, title на span, тексты, href-префиксы. Хэш-классы — не использовать.
- Старые селекторы v1.8 (#pv_photo, .pv_bottom_actions, .pv_more_acts, a.pv_more_act_item, button.pv_actions_more, .pv_album_name) в новой вёрстке ОТСУТСТВУЮТ — не возвращать.
- Пункт меню «Открыть оригинал» рендерится только после НАВЕДЕНИЯ на «Ещё» — в DOM его нет, поэтому меню открывается программно (v1.10+).
- Оригинал НЕ вычисляется из src: у него другой id файла и свой подписанный u-токен (напр. src .../S-B2XN...jpg?as=...&cs=640x0&u=ie0R... vs оригинал .../6KclUJ...jpg?...&cs=1080x0&u=y4aP...). Срез query даёт 404. Источник истины — href пункта «Открыть оригинал»; фолбэк — img.src как есть (с query).
- ПОДТВЕРЖДЕНО (v1.10.1): пункт «Открыть оригинал» — это `<a href>` с готовым оригиналом (sun9-*.vkuserphoto.ru, /s/v1/ig1/..., cs=2560x0). fetchOriginalFromMenu читает item.href; вложенный a и data-href — запасные ветки.
- Отладка меню: попап закрывается на blur и не инспектируется в Elements — использовать временный дампер в скрипте (поллинг DOM + outerHTML в консоль) или Rendering → Emulate a focused page. После снятия разметки дампер удалять.
- Кнопка «Ещё»: button[aria-expanded="false"] + span[title="Ещё"]. Скрытие/удаление пробовали (v1.11.0–1.11.5) — по просьбе пользователя возвращена видимой в v1.11.6.
- Соседние кнопки панели («Поделиться», «Сохранить к себе») — тоже button + span[title]; донор fontSize.
- Комментарий — div[contenteditable="true"] (role=textbox): хоткеи игнорировать и при isContentEditable.
- Любые DOM-правки из обработчика наблюдателя делать идемпотентно (иначе mutation → observer → запись → бесконечный цикл раз в 200мс; ловили в v1.8).
- img берём по img[alt="Фотография"][src], фолбэк img[src] (в контейнере фото бывают аватары/чужие img).
- Средняя кнопка мыши шлёт auxclick, а не click — оба обработчика обязательны.
- Скрипт тестируется в установленной копии Tampermonkey: правка в репо применяется после пуша в main (автообновление по @updateURL) или ручной перевставки файла в TM.
- toast z-index 999999, pointer-events none; старый .my-toast удаляется перед новым.

## КАК ПОЛУЧАЕТСЯ МЕНЮ (главное, что легко забыть)
1. findMoreButton() находит button «Ещё» (span[title="Ещё"]) вне SEL_VIEWER, в диалоге.
2. fireHoverSequence(moreBtn) шлёт синтетические pointerover/pointerenter/mouseover/mouseenter/pointermove/mousemove (координаты центра rect). Только так меню открывается: click()/mousedown не работают.
3. Поллинг 80×25 мс: findOriginalMenuItem() ищет в document элемент (a[href] / [role=menuitem] / [role=option] / button) с textContent.trim() === 'Открыть оригинал', вне SEL_VIEWER. Реально находится за ~50–100 мс.
4. Берётся item.href (пункт — <a> с оригиналом); запасные — вложенный a[href], data-href.
5. fireHoverAway + Escape если aria-expanded=true (меню может остаться открытым визуально — закрывается реальным движением мыши).
6. Результат кэшируется в cachedOriginal по ключу img.src.
Если меню не открылось / не нашлось — фолбэк img.src как есть (лог «ФОЛБЭК на src»).

## ПОЧИНКА, ЕСЛИ СЛОМАЛОСЬ (порядок действий)
1. Попросить у пользователя консоль с префиксом [VK-Hotkey] после Shift+Q/Ctrl+Q. В консоль попадают только ошибки (logErr), поэтому по логам видно только провалы:
   - ошибок нет, но оригинал не открылся → временно вернуть отладочные логи (шаги 2-4) и повторить;
   - «fetch: кнопка «Ещё» не найдена» → findMoreButton не нашёл «Ещё» (изменился DOM панели);
   - «событие ...» / «fetch: события наведения не отправились» → сломался конструктор событий (никакого view: window в песочнице TM);
   - «fetch: пункт «Открыть оригинал» не найден за 2000мс» + «похожих попапов в DOM: N» → меню не открывается (VK сменил триггер hover → click/pointerdown, или кнопку искать иначе) либо пункт называется иначе;
   - «fetch: у пункта меню нет ссылки» + outerHTML → изменилась разметка пункта меню;
   - «ФОЛБЭК на src (ресайз)» → меню не дало ссылку.
2. Снять актуальный DOM вьюера: в консоли на открытом фото выполнить хелпер (одной строкой):
   `(()=>{const a=[...document.querySelectorAll('button[aria-expanded], [role="button"]')].map(b=>b.outerHTML.slice(0,300)); console.log('[VK-Hotkey] кнопки: ' + a.join(' || ')); console.log('[VK-Hotkey] диалог: ' + (document.querySelector('[role="dialog"]')||document.body).outerHTML.slice(0,4000));})()`
3. Если нужно поймать именно попап меню: он закрывается на blur и в Elements не инспектируется. Использовать временный дампер прямо в скрипте: после fireHoverSequence поллить DOM ~2 сек и логировать outerHTML новых узлов вне SEL_VIEWER (или попросить пользователя включить Rendering → Emulate a focused page). После снятия разметки дампер убрать.
4. Проверить ключевые опоры в разметке (data-атрибуты/ARIA/title/тексты/href), НЕ хэш-классы. Обновить только сломанный шаг (findMoreButton / findOriginalMenuItem / fireHoverSequence / извлечение href).
5. Если пункт меню перестал быть <a href>: посмотреть фактический тег/атрибут (data-href, дочерний a, неизвестный атрибут) и учесть в fetchOriginalFromMenu.
6. После правки: поднять @version (patch/minor по правилам), обновить этот AGENTS.md, закоммитить и запушить в main; попросить пользователя проверить в TM.

## ИСТОРИЯ ВЕРСИЙ (кратко)
- 1.8: старая вёрстка VK (селекторы #pv_photo и т.п.), умерла с редизайном.
- 1.9: новая вёрстка, поиск по data-*/ARIA/title/текстам, оригинал: buildUpgradedUrl + probeImage.
- 1.10.x: открытие меню программно; выяснилось, что нужно hover, а не click; убрано view: window; 1.10.7 — рабочее открытие оригинала из меню.
- 1.11: план Б (перехват клика) сделали и откатили; 1.11.0–1.11.5 — Save на оригинале, скрытие «Ещё» (потом отменено), оформление ссылок, GitHub-репо + автообновление, README; 1.11.6 — «Ещё» снова видима, разделители убраны; 1.11.7 — убрано переименование альбома; 1.11.8 — оставлены только логи ошибок; 1.11.9 — мелкие оптимизации.
- 1.12.0: упрощение кода — удалены cs=max-фолбэк (buildUpgradedUrl/probeImage), removeMoreButton, сведён getFontSize, упрощены hover-хелперы и createActionLink, onPhotoViewOpened/beforeunload.
- 1.12.1: addLinks делает до 3 попыток (150мс) при отсутствии группы кнопок — убирает ложную ошибку при открытии вьюера.
- 1.12.2: init запускается сразу при наличии body (не ждёт window.load — на холодной загрузке VK кнопки не появлялись до перезагрузки); метка data-vk-hotkey (loaded/init/links) для диагностики.
- 1.12.3: getViewerRoot ищет диалог через closest к активному фото (фикс пропажи кнопок после быстрой прокрутки ленты — в DOM оставались старые диалоги); логи addLinks разделены («кнопка Ещё не найдена» / «группа кнопок не найдена»).
- 1.12.4: в логи и метку data-vk-hotkey добавлена версия скрипта (GM_info) — видно, какая копия реально работает в Tampermonkey.
- 1.12.5: горячие клавиши вынесены в константы HOTKEY_SAVE/HOTKEY_OPEN (e.code + ctrl/shift/alt, isHotkeyMatch), в комментах примеры (стрелки, нампад, комбинации); вместо keyCode 81.
- 1.12.6: обновлено @description в шапке; README — раздел «Смена клавиш», упоминание версии в логах/метке.
- 1.12.7: на ссылках Save/Open второй строкой мелким серым выводится сочетание клавиш (formatHotkeyLabel из HOTKEY_SAVE/HOTKEY_OPEN).

## СТИЛЬ ОБЩЕНИЯ
- Русский, кратко. Правки вносить в единственный `vk-image-view-hotkey.user.js` (поднимая @version), коммитить и пушить. Не добавлять лишних фич/рефакторинга без просьбы.
