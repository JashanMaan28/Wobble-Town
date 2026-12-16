// The game's icons: solid shapes drawn with the .wk-ico class (a white sticker with a dark edge).
// They come from Phosphor Icons (MIT licence), the "fill" set. Never use emoji for an icon.
//
// This file is the set the menus and most HUDs share. A minigame that needs an icon that isn't
// here imports it in its own folder, so it ships in that game's chunk and not in everyone's:
//
//     import sword from '@phosphor-icons/core/fill/sword-fill.svg?raw';
//     el.innerHTML = svgIcon(sword);            // or <Icon raw={sword} /> in React
//
// A game's def.ts must import its one icon that way too (def.ts is in the first download; this file isn't).
// Browse every icon at https://phosphoricons.com (pick "Fill").

import i_play from '@phosphor-icons/core/fill/play-fill.svg?raw';
import i_pause from '@phosphor-icons/core/fill/pause-fill.svg?raw';
import i_back from '@phosphor-icons/core/fill/arrow-fat-left-fill.svg?raw';
import i_close from '@phosphor-icons/core/fill/x-fill.svg?raw';
import i_check from '@phosphor-icons/core/fill/check-fat-fill.svg?raw';
import i_plus from '@phosphor-icons/core/fill/plus-fill.svg?raw';
import i_minus from '@phosphor-icons/core/fill/minus-fill.svg?raw';
import i_more from '@phosphor-icons/core/fill/dots-three-fill.svg?raw';
import i_search from '@phosphor-icons/core/fill/magnifying-glass-fill.svg?raw';
import i_up from '@phosphor-icons/core/fill/arrow-up-fill.svg?raw';
import i_down from '@phosphor-icons/core/fill/arrow-down-fill.svg?raw';
import i_left from '@phosphor-icons/core/fill/arrow-left-fill.svg?raw';
import i_right from '@phosphor-icons/core/fill/arrow-right-fill.svg?raw';
import i_caretLeft from '@phosphor-icons/core/fill/caret-left-fill.svg?raw';
import i_caretRight from '@phosphor-icons/core/fill/caret-right-fill.svg?raw';
import i_caretUp from '@phosphor-icons/core/fill/caret-up-fill.svg?raw';
import i_caretDown from '@phosphor-icons/core/fill/caret-down-fill.svg?raw';
import i_menu from '@phosphor-icons/core/fill/list-fill.svg?raw';
import i_home from '@phosphor-icons/core/fill/house-fill.svg?raw';
import i_leave from '@phosphor-icons/core/fill/door-open-fill.svg?raw';
import i_reset from '@phosphor-icons/core/fill/arrow-counter-clockwise-fill.svg?raw';
import i_shuffle from '@phosphor-icons/core/fill/shuffle-fill.svg?raw';
import i_repeat from '@phosphor-icons/core/fill/repeat-fill.svg?raw';
import i_skip from '@phosphor-icons/core/fill/skip-forward-fill.svg?raw';
import i_fast from '@phosphor-icons/core/fill/fast-forward-fill.svg?raw';
import i_games from '@phosphor-icons/core/fill/game-controller-fill.svg?raw';
import i_locker from '@phosphor-icons/core/fill/coat-hanger-fill.svg?raw';
import i_friends from '@phosphor-icons/core/fill/users-fill.svg?raw';
import i_people from '@phosphor-icons/core/fill/users-three-fill.svg?raw';
import i_trophy from '@phosphor-icons/core/fill/trophy-fill.svg?raw';
import i_settings from '@phosphor-icons/core/fill/gear-six-fill.svg?raw';
import i_help from '@phosphor-icons/core/fill/question-fill.svg?raw';
import i_account from '@phosphor-icons/core/fill/user-fill.svg?raw';
import i_chat from '@phosphor-icons/core/fill/chat-circle-dots-fill.svg?raw';
import i_car from '@phosphor-icons/core/fill/car-profile-fill.svg?raw';
import i_plane from '@phosphor-icons/core/fill/airplane-tilt-fill.svg?raw';
import i_emote from '@phosphor-icons/core/fill/smiley-fill.svg?raw';
import i_tv from '@phosphor-icons/core/fill/television-simple-fill.svg?raw';
import i_sofa from '@phosphor-icons/core/fill/couch-fill.svg?raw';
import i_shop from '@phosphor-icons/core/fill/shopping-cart-fill.svg?raw';
import i_pin from '@phosphor-icons/core/fill/map-pin-fill.svg?raw';
import i_globe from '@phosphor-icons/core/fill/globe-fill.svg?raw';
import i_user from '@phosphor-icons/core/fill/user-fill.svg?raw';
import i_userAdd from '@phosphor-icons/core/fill/user-plus-fill.svg?raw';
import i_crown from '@phosphor-icons/core/fill/crown-simple-fill.svg?raw';
import i_party from '@phosphor-icons/core/fill/confetti-fill.svg?raw';
import i_star from '@phosphor-icons/core/fill/star-fill.svg?raw';
import i_medal from '@phosphor-icons/core/fill/medal-fill.svg?raw';
import i_ranking from '@phosphor-icons/core/fill/ranking-fill.svg?raw';
import i_robot from '@phosphor-icons/core/fill/robot-fill.svg?raw';
import i_ghost from '@phosphor-icons/core/fill/ghost-fill.svg?raw';
import i_watch from '@phosphor-icons/core/fill/eye-fill.svg?raw';
import i_hide from '@phosphor-icons/core/fill/eye-slash-fill.svg?raw';
import i_lock from '@phosphor-icons/core/fill/lock-key-fill.svg?raw';
import i_key from '@phosphor-icons/core/fill/key-fill.svg?raw';
import i_ban from '@phosphor-icons/core/fill/prohibit-fill.svg?raw';
import i_shield from '@phosphor-icons/core/fill/shield-fill.svg?raw';
import i_shieldCheck from '@phosphor-icons/core/fill/shield-check-fill.svg?raw';
import i_megaphone from '@phosphor-icons/core/fill/megaphone-fill.svg?raw';
import i_bell from '@phosphor-icons/core/fill/bell-fill.svg?raw';
import i_envelope from '@phosphor-icons/core/fill/envelope-fill.svg?raw';
import i_login from '@phosphor-icons/core/fill/sign-in-fill.svg?raw';
import i_logout from '@phosphor-icons/core/fill/sign-out-fill.svg?raw';
import i_save from '@phosphor-icons/core/fill/floppy-disk-fill.svg?raw';
import i_trash from '@phosphor-icons/core/fill/trash-fill.svg?raw';
import i_edit from '@phosphor-icons/core/fill/pencil-simple-fill.svg?raw';
import i_link from '@phosphor-icons/core/fill/link-fill.svg?raw';
import i_wave from '@phosphor-icons/core/fill/hand-waving-fill.svg?raw';
import i_like from '@phosphor-icons/core/fill/thumbs-up-fill.svg?raw';
import i_heart from '@phosphor-icons/core/fill/heart-fill.svg?raw';
import i_bolt from '@phosphor-icons/core/fill/lightning-fill.svg?raw';
import i_timer from '@phosphor-icons/core/fill/timer-fill.svg?raw';
import i_clock from '@phosphor-icons/core/fill/clock-fill.svg?raw';
import i_hourglass from '@phosphor-icons/core/fill/hourglass-fill.svg?raw';
import i_sun from '@phosphor-icons/core/fill/sun-fill.svg?raw';
import i_moon from '@phosphor-icons/core/fill/moon-fill.svg?raw';
import i_warning from '@phosphor-icons/core/fill/warning-fill.svg?raw';
import i_info from '@phosphor-icons/core/fill/info-fill.svg?raw';
import i_wifi from '@phosphor-icons/core/fill/wifi-high-fill.svg?raw';
import i_wifiOff from '@phosphor-icons/core/fill/wifi-slash-fill.svg?raw';
import i_signal from '@phosphor-icons/core/fill/cell-signal-full-fill.svg?raw';
import i_sound from '@phosphor-icons/core/fill/speaker-high-fill.svg?raw';
import i_mute from '@phosphor-icons/core/fill/speaker-slash-fill.svg?raw';
import i_fullscreen from '@phosphor-icons/core/fill/corners-out-fill.svg?raw';
import i_speed from '@phosphor-icons/core/fill/gauge-fill.svg?raw';
import i_coins from '@phosphor-icons/core/fill/coins-fill.svg?raw';
import i_keyboard from '@phosphor-icons/core/fill/keyboard-fill.svg?raw';
import i_mouse from '@phosphor-icons/core/fill/mouse-left-click-fill.svg?raw';
import i_click from '@phosphor-icons/core/fill/cursor-click-fill.svg?raw';
import i_phone from '@phosphor-icons/core/fill/device-mobile-fill.svg?raw';
import i_camera from '@phosphor-icons/core/fill/camera-fill.svg?raw';
import i_video from '@phosphor-icons/core/fill/video-camera-fill.svg?raw';
import i_mic from '@phosphor-icons/core/fill/microphone-fill.svg?raw';
import i_flag from '@phosphor-icons/core/fill/flag-checkered-fill.svg?raw';
import i_wheel from '@phosphor-icons/core/fill/steering-wheel-fill.svg?raw';
import i_glove from '@phosphor-icons/core/fill/boxing-glove-fill.svg?raw';
import i_fist from '@phosphor-icons/core/fill/hand-fist-fill.svg?raw';
import i_grab from '@phosphor-icons/core/fill/hand-grabbing-fill.svg?raw';
import i_crosshair from '@phosphor-icons/core/fill/crosshair-fill.svg?raw';
import i_target from '@phosphor-icons/core/fill/target-fill.svg?raw';
import i_sword from '@phosphor-icons/core/fill/sword-fill.svg?raw';
import i_bomb from '@phosphor-icons/core/fill/bomb-fill.svg?raw';
import i_rocket from '@phosphor-icons/core/fill/rocket-launch-fill.svg?raw';
import i_skull from '@phosphor-icons/core/fill/skull-fill.svg?raw';
import i_fire from '@phosphor-icons/core/fill/fire-fill.svg?raw';
import i_snow from '@phosphor-icons/core/fill/snowflake-fill.svg?raw';
import i_drop from '@phosphor-icons/core/fill/drop-fill.svg?raw';
import i_wind from '@phosphor-icons/core/fill/wind-fill.svg?raw';
import i_ball from '@phosphor-icons/core/fill/soccer-ball-fill.svg?raw';
import i_volleyball from '@phosphor-icons/core/fill/volleyball-fill.svg?raw';
import i_racquet from '@phosphor-icons/core/fill/racquet-fill.svg?raw';
import i_box from '@phosphor-icons/core/fill/package-fill.svg?raw';
import i_cone from '@phosphor-icons/core/fill/traffic-cone-fill.svg?raw';
import i_mask from '@phosphor-icons/core/fill/mask-happy-fill.svg?raw';
import i_brush from '@phosphor-icons/core/fill/paint-brush-fill.svg?raw';
import i_roller from '@phosphor-icons/core/fill/paint-roller-fill.svg?raw';
import i_bucket from '@phosphor-icons/core/fill/paint-bucket-fill.svg?raw';
import i_eyedropper from '@phosphor-icons/core/fill/eyedropper-fill.svg?raw';
import i_palette from '@phosphor-icons/core/fill/palette-fill.svg?raw';
import i_cards from '@phosphor-icons/core/fill/cards-three-fill.svg?raw';
import i_spade from '@phosphor-icons/core/fill/spade-fill.svg?raw';
import i_club from '@phosphor-icons/core/fill/club-fill.svg?raw';
import i_diamond from '@phosphor-icons/core/fill/diamond-fill.svg?raw';
import i_dice from '@phosphor-icons/core/fill/dice-five-fill.svg?raw';
import i_bed from '@phosphor-icons/core/fill/bed-fill.svg?raw';
import i_cube from '@phosphor-icons/core/fill/cube-fill.svg?raw';
import i_wall from '@phosphor-icons/core/fill/wall-fill.svg?raw';
import i_hammer from '@phosphor-icons/core/fill/hammer-fill.svg?raw';
import i_binoculars from '@phosphor-icons/core/fill/binoculars-fill.svg?raw';
import i_flashlight from '@phosphor-icons/core/fill/flashlight-fill.svg?raw';
import i_run from '@phosphor-icons/core/fill/person-simple-run-fill.svg?raw';
import i_walk from '@phosphor-icons/core/fill/person-simple-walk-fill.svg?raw';
// added for the menus and the town HUD
import i_tap from '@phosphor-icons/core/fill/hand-tap-fill.svg?raw';
import i_send from '@phosphor-icons/core/fill/paper-plane-tilt-fill.svg?raw';
import i_shirt from '@phosphor-icons/core/fill/t-shirt-fill.svg?raw';
import i_pants from '@phosphor-icons/core/fill/pants-fill.svg?raw';
import i_backpack from '@phosphor-icons/core/fill/backpack-fill.svg?raw';
import i_tag from '@phosphor-icons/core/fill/tag-fill.svg?raw';
import i_sparkle from '@phosphor-icons/core/fill/sparkle-fill.svg?raw';
import i_cheer from '@phosphor-icons/core/fill/person-arms-spread-fill.svg?raw';
import i_map from '@phosphor-icons/core/fill/map-trifold-fill.svg?raw';
import i_joystick from '@phosphor-icons/core/fill/joystick-fill.svg?raw';
import i_store from '@phosphor-icons/core/fill/storefront-fill.svg?raw';
import i_tree from '@phosphor-icons/core/fill/tree-fill.svg?raw';
import i_house from '@phosphor-icons/core/fill/house-line-fill.svg?raw';
import i_bulb from '@phosphor-icons/core/fill/lightbulb-fill.svg?raw';
import i_broom from '@phosphor-icons/core/fill/broom-fill.svg?raw';
import i_wink from '@phosphor-icons/core/fill/smiley-wink-fill.svg?raw';
import i_body from '@phosphor-icons/core/fill/person-fill.svg?raw';
import i_cap from '@phosphor-icons/core/fill/baseball-cap-fill.svg?raw';
import i_shoe from '@phosphor-icons/core/fill/sneaker-fill.svg?raw';
import i_point from '@phosphor-icons/core/fill/hand-pointing-fill.svg?raw';
import i_palm from '@phosphor-icons/core/fill/hand-palm-fill.svg?raw';
import i_chair from '@phosphor-icons/core/fill/chair-fill.svg?raw';
import i_scissors from '@phosphor-icons/core/fill/scissors-fill.svg?raw';
import i_lego from '@phosphor-icons/core/fill/lego-smiley-fill.svg?raw';
import i_signalLow from '@phosphor-icons/core/fill/cell-signal-low-fill.svg?raw';
import i_signalMid from '@phosphor-icons/core/fill/cell-signal-medium-fill.svg?raw';
import i_music from '@phosphor-icons/core/fill/music-notes-fill.svg?raw';
import i_spin from '@phosphor-icons/core/fill/arrows-left-right-fill.svg?raw';
import i_refresh from '@phosphor-icons/core/fill/arrows-clockwise-fill.svg?raw';
import i_hat from '@phosphor-icons/core/fill/cowboy-hat-fill.svg?raw';
import i_jumpUp from '@phosphor-icons/core/fill/arrow-fat-up-fill.svg?raw';
import i_fireSimple from '@phosphor-icons/core/fill/fire-simple-fill.svg?raw';
import i_seal from '@phosphor-icons/core/fill/seal-check-fill.svg?raw';
import i_idCard from '@phosphor-icons/core/fill/identification-card-fill.svg?raw';
import i_zzz from '@phosphor-icons/core/fill/moon-stars-fill.svg?raw';
import i_gift from '@phosphor-icons/core/fill/gift-fill.svg?raw';
import i_handHeart from '@phosphor-icons/core/fill/hand-heart-fill.svg?raw';
import i_confetti from '@phosphor-icons/core/fill/confetti-fill.svg?raw';
import i_starFour from '@phosphor-icons/core/fill/star-four-fill.svg?raw';
import i_server from '@phosphor-icons/core/fill/hard-drives-fill.svg?raw';
import i_calendar from '@phosphor-icons/core/fill/calendar-star-fill.svg?raw';
import i_shootingStar from '@phosphor-icons/core/fill/shooting-star-fill.svg?raw';
import i_coffee from '@phosphor-icons/core/fill/coffee-fill.svg?raw';

/** the raw SVG text of each icon, by our name for it */
export const ICONS = {
    play: i_play,
    pause: i_pause,
    back: i_back,
    close: i_close,
    check: i_check,
    plus: i_plus,
    minus: i_minus,
    more: i_more,
    search: i_search,
    up: i_up,
    down: i_down,
    left: i_left,
    right: i_right,
    caretLeft: i_caretLeft,
    caretRight: i_caretRight,
    caretUp: i_caretUp,
    caretDown: i_caretDown,
    menu: i_menu,
    home: i_home,
    leave: i_leave,
    reset: i_reset,
    shuffle: i_shuffle,
    repeat: i_repeat,
    skip: i_skip,
    fast: i_fast,
    games: i_games,
    locker: i_locker,
    friends: i_friends,
    people: i_people,
    trophy: i_trophy,
    settings: i_settings,
    help: i_help,
    account: i_account,
    chat: i_chat,
    car: i_car,
    plane: i_plane,
    emote: i_emote,
    tv: i_tv,
    sofa: i_sofa,
    shop: i_shop,
    pin: i_pin,
    globe: i_globe,
    user: i_user,
    userAdd: i_userAdd,
    crown: i_crown,
    party: i_party,
    star: i_star,
    medal: i_medal,
    ranking: i_ranking,
    robot: i_robot,
    ghost: i_ghost,
    watch: i_watch,
    hide: i_hide,
    lock: i_lock,
    key: i_key,
    ban: i_ban,
    shield: i_shield,
    shieldCheck: i_shieldCheck,
    megaphone: i_megaphone,
    bell: i_bell,
    envelope: i_envelope,
    login: i_login,
    logout: i_logout,
    save: i_save,
    trash: i_trash,
    edit: i_edit,
    link: i_link,
    wave: i_wave,
    like: i_like,
    heart: i_heart,
    bolt: i_bolt,
    timer: i_timer,
    clock: i_clock,
    hourglass: i_hourglass,
    sun: i_sun,
    moon: i_moon,
    warning: i_warning,
    info: i_info,
    wifi: i_wifi,
    wifiOff: i_wifiOff,
    signal: i_signal,
    sound: i_sound,
    mute: i_mute,
    fullscreen: i_fullscreen,
    speed: i_speed,
    coins: i_coins,
    keyboard: i_keyboard,
    mouse: i_mouse,
    click: i_click,
    phone: i_phone,
    camera: i_camera,
    video: i_video,
    mic: i_mic,
    flag: i_flag,
    wheel: i_wheel,
    glove: i_glove,
    fist: i_fist,
    grab: i_grab,
    crosshair: i_crosshair,
    target: i_target,
    sword: i_sword,
    bomb: i_bomb,
    rocket: i_rocket,
    skull: i_skull,
    fire: i_fire,
    snow: i_snow,
    drop: i_drop,
    wind: i_wind,
    ball: i_ball,
    volleyball: i_volleyball,
    racquet: i_racquet,
    box: i_box,
    cone: i_cone,
    mask: i_mask,
    brush: i_brush,
    roller: i_roller,
    bucket: i_bucket,
    eyedropper: i_eyedropper,
    palette: i_palette,
    cards: i_cards,
    spade: i_spade,
    club: i_club,
    diamond: i_diamond,
    dice: i_dice,
    bed: i_bed,
    cube: i_cube,
    wall: i_wall,
    hammer: i_hammer,
    binoculars: i_binoculars,
    flashlight: i_flashlight,
    run: i_run,
    walk: i_walk,
    tap: i_tap,
    send: i_send,
    shirt: i_shirt,
    pants: i_pants,
    backpack: i_backpack,
    tag: i_tag,
    sparkle: i_sparkle,
    cheer: i_cheer,
    map: i_map,
    joystick: i_joystick,
    store: i_store,
    tree: i_tree,
    house: i_house,
    bulb: i_bulb,
    broom: i_broom,
    wink: i_wink,
    body: i_body,
    cap: i_cap,
    shoe: i_shoe,
    point: i_point,
    palm: i_palm,
    chair: i_chair,
    scissors: i_scissors,
    lego: i_lego,
    signalLow: i_signalLow,
    signalMid: i_signalMid,
    music: i_music,
    spin: i_spin,
    refresh: i_refresh,
    hat: i_hat,
    jumpUp: i_jumpUp,
    fireSimple: i_fireSimple,
    seal: i_seal,
    idCard: i_idCard,
    zzz: i_zzz,
    gift: i_gift,
    handHeart: i_handHeart,
    confetti: i_confetti,
    starFour: i_starFour,
    server: i_server,
    calendar: i_calendar,
    shootingStar: i_shootingStar,
    coffee: i_coffee,
} as const;

export type IconName = keyof typeof ICONS;
