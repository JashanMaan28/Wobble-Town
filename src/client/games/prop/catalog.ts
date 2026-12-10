// The props modelled in Sculta (art/sculta/prop/<cat>/<id>.sculta, served as public/prop/<cat>.glb). Each one's size is
// written here, not read from its model: the size is its collision box and its health, so it must be the same on
// every screen whether the model has arrived or not. Until it arrives the game draws a stand-in (a coloured box,
// cylinder, ball or cone of that size, with a band of the second colour on top); when it does, the model is
// stretched to exactly this size (models.ts).

import i_fridge from '@phosphor-icons/core/fill/thermometer-cold-fill.svg?raw';
import i_stove from '@phosphor-icons/core/fill/oven-fill.svg?raw';
import i_pot from '@phosphor-icons/core/fill/cooking-pot-fill.svg?raw';
import i_toaster from '@phosphor-icons/core/fill/bread-fill.svg?raw';
import i_kettle from '@phosphor-icons/core/fill/tea-bag-fill.svg?raw';
import i_stool from '@phosphor-icons/core/fill/stool-fill.svg?raw';
import i_shake from '@phosphor-icons/core/fill/pint-glass-fill.svg?raw';
import i_burger from '@phosphor-icons/core/fill/hamburger-fill.svg?raw';
import i_drop from '@phosphor-icons/core/fill/drop-fill.svg?raw';
import i_cake from '@phosphor-icons/core/fill/cake-fill.svg?raw';
import i_vinyl from '@phosphor-icons/core/fill/vinyl-record-fill.svg?raw';
import i_bean from '@phosphor-icons/core/fill/coffee-bean-fill.svg?raw';
import i_bowl from '@phosphor-icons/core/fill/bowl-food-fill.svg?raw';
import i_flame from '@phosphor-icons/core/fill/flame-fill.svg?raw';
import i_moon from '@phosphor-icons/core/fill/moon-fill.svg?raw';
import i_armchair from '@phosphor-icons/core/fill/armchair-fill.svg?raw';
import i_clock from '@phosphor-icons/core/fill/clock-fill.svg?raw';
import i_orange from '@phosphor-icons/core/fill/orange-fill.svg?raw';
import i_skull from '@phosphor-icons/core/fill/skull-fill.svg?raw';
import i_steam from '@phosphor-icons/core/fill/bowl-steam-fill.svg?raw';
import i_shield from '@phosphor-icons/core/fill/shield-fill.svg?raw';
import i_ghost from '@phosphor-icons/core/fill/ghost-fill.svg?raw';
import i_piano from '@phosphor-icons/core/fill/piano-keys-fill.svg?raw';
import i_turret from '@phosphor-icons/core/fill/castle-turret-fill.svg?raw';
import i_flask from '@phosphor-icons/core/fill/flask-fill.svg?raw';
import i_tulip from '@phosphor-icons/core/fill/flower-tulip-fill.svg?raw';
import i_cart from '@phosphor-icons/core/fill/shopping-cart-fill.svg?raw';
import i_basket from '@phosphor-icons/core/fill/basket-fill.svg?raw';
import i_slice from '@phosphor-icons/core/fill/orange-slice-fill.svg?raw';
import i_grains from '@phosphor-icons/core/fill/grains-fill.svg?raw';
import i_jar from '@phosphor-icons/core/fill/jar-label-fill.svg?raw';
import i_half from '@phosphor-icons/core/fill/drop-half-fill.svg?raw';
import i_cherries from '@phosphor-icons/core/fill/cherries-fill.svg?raw';
import i_bottle from '@phosphor-icons/core/fill/beer-bottle-fill.svg?raw';
import i_cheese from '@phosphor-icons/core/fill/cheese-fill.svg?raw';
import i_warning from '@phosphor-icons/core/fill/warning-fill.svg?raw';
import i_egg from '@phosphor-icons/core/fill/egg-fill.svg?raw';
import i_spray from '@phosphor-icons/core/fill/spray-bottle-fill.svg?raw';
import i_carrot from '@phosphor-icons/core/fill/carrot-fill.svg?raw';
import i_tent from '@phosphor-icons/core/fill/tent-fill.svg?raw';
import i_log from '@phosphor-icons/core/fill/log-fill.svg?raw';
import i_tree from '@phosphor-icons/core/fill/tree-fill.svg?raw';
import i_mountains from '@phosphor-icons/core/fill/mountains-fill.svg?raw';
import i_plant from '@phosphor-icons/core/fill/plant-fill.svg?raw';
import i_campfire from '@phosphor-icons/core/fill/campfire-fill.svg?raw';
import i_snow from '@phosphor-icons/core/fill/snowflake-fill.svg?raw';
import i_pendant from '@phosphor-icons/core/fill/lamp-pendant-fill.svg?raw';
import i_backpack from '@phosphor-icons/core/fill/backpack-fill.svg?raw';
import i_boat from '@phosphor-icons/core/fill/boat-fill.svg?raw';
import i_umbrella from '@phosphor-icons/core/fill/umbrella-fill.svg?raw';
import i_bed from '@phosphor-icons/core/fill/bed-fill.svg?raw';
import i_signpost from '@phosphor-icons/core/fill/signpost-fill.svg?raw';
import i_axe from '@phosphor-icons/core/fill/axe-fill.svg?raw';
import i_bomb from '@phosphor-icons/core/fill/bomb-fill.svg?raw';
import i_circles from '@phosphor-icons/core/fill/circles-three-fill.svg?raw';
import i_chest from '@phosphor-icons/core/fill/treasure-chest-fill.svg?raw';
import i_anchor from '@phosphor-icons/core/fill/anchor-fill.svg?raw';
import i_spiral from '@phosphor-icons/core/fill/spiral-fill.svg?raw';
import i_buoy from '@phosphor-icons/core/fill/lifebuoy-fill.svg?raw';
import i_bucket from '@phosphor-icons/core/fill/paint-bucket-fill.svg?raw';
import i_bag from '@phosphor-icons/core/fill/bag-simple-fill.svg?raw';
import i_wine from '@phosphor-icons/core/fill/wine-fill.svg?raw';
import i_wheel from '@phosphor-icons/core/fill/steering-wheel-fill.svg?raw';
import i_bird from '@phosphor-icons/core/fill/bird-fill.svg?raw';
import i_fire from '@phosphor-icons/core/fill/fire-fill.svg?raw';
import i_desk from '@phosphor-icons/core/fill/desk-fill.svg?raw';
import i_globe from '@phosphor-icons/core/fill/globe-stand-fill.svg?raw';
import i_trophy from '@phosphor-icons/core/fill/trophy-fill.svg?raw';
import i_bball from '@phosphor-icons/core/fill/basketball-fill.svg?raw';
import i_scope from '@phosphor-icons/core/fill/microscope-fill.svg?raw';
import i_leaf from '@phosphor-icons/core/fill/leaf-fill.svg?raw';
import i_calc from '@phosphor-icons/core/fill/calculator-fill.svg?raw';
import i_pencil from '@phosphor-icons/core/fill/pencil-fill.svg?raw';
import i_fork from '@phosphor-icons/core/fill/fork-knife-fill.svg?raw';
import i_palette from '@phosphor-icons/core/fill/palette-fill.svg?raw';
import i_book from '@phosphor-icons/core/fill/book-open-fill.svg?raw';
import i_bone from '@phosphor-icons/core/fill/bone-fill.svg?raw';
import i_ochair from '@phosphor-icons/core/fill/office-chair-fill.svg?raw';
import i_printer from '@phosphor-icons/core/fill/printer-fill.svg?raw';
import i_desktop from '@phosphor-icons/core/fill/desktop-fill.svg?raw';
import i_folders from '@phosphor-icons/core/fill/folders-fill.svg?raw';
import i_lamp from '@phosphor-icons/core/fill/lamp-fill.svg?raw';
import i_coffee from '@phosphor-icons/core/fill/coffee-fill.svg?raw';
import i_phone from '@phosphor-icons/core/fill/phone-fill.svg?raw';
import i_drives from '@phosphor-icons/core/fill/hard-drives-fill.svg?raw';
import i_note from '@phosphor-icons/core/fill/note-fill.svg?raw';
import i_store from '@phosphor-icons/core/fill/storefront-fill.svg?raw';
import i_potted from '@phosphor-icons/core/fill/potted-plant-fill.svg?raw';
import i_scissors from '@phosphor-icons/core/fill/scissors-fill.svg?raw';

/** the model files: public/prop/<cat>.glb */
export const PROP_CATS = ['kitchen', 'spooky', 'market', 'camp', 'pirate', 'school', 'office'] as const;
export type PropCat = typeof PROP_CATS[number];

/** a stand-in's shape, its colour and the colour of the band on top */
export type Look = readonly ['box' | 'cyl' | 'ball' | 'cone', string, string];

export interface ModelProp {
    id: string;
    name: string;
    icon: string;
    cat: PropCat;
    /** width (x), height (y), depth (z) in studs; the model's front faces +z */
    size: readonly [number, number, number];
    look: Look;
}

type Row = [string, string, string, number, number, number, Look['0'], string, string];
const cat = (c: PropCat, rows: Row[]): ModelProp[] => rows.map(([id, name, icon, w, h, d, s, a, b]) => ({ id, name, icon, cat: c, size: [w, h, d], look: [s, a, b] }));

export const MODEL_PROPS: readonly ModelProp[] = [
    ...cat('kitchen', [
        ['fridge', 'Fridge', i_fridge, 3.4, 7.2, 3.0, 'box', '#eef3f6', '#9aa3ad'],
        ['stove', 'Stove', i_stove, 3.6, 3.8, 3.0, 'box', '#f2f2f2', '#2b2e35'],
        ['pot', 'Cooking Pot', i_pot, 2.4, 1.5, 1.8, 'cyl', '#9aa3ad', '#5d6670'],
        ['toaster', 'Toaster', i_toaster, 1.5, 1.1, 1.0, 'box', '#e85d75', '#c8ccd2'],
        ['kettle', 'Kettle', i_kettle, 1.3, 1.4, 1.0, 'cyl', '#3d8fe8', '#222222'],
        ['stool', 'Bar Stool', i_stool, 1.6, 3.2, 1.6, 'cyl', '#e23b3b', '#c8ccd2'],
        ['milkshake', 'Milkshake', i_shake, 0.8, 2.0, 0.8, 'cyl', '#ff9ec8', '#ffffff'],
        ['burger', 'Burger', i_burger, 1.3, 1.0, 1.3, 'cyl', '#d9944a', '#5a3a22'],
        ['ketchup', 'Ketchup', i_drop, 0.6, 1.5, 0.6, 'cyl', '#d62d2d', '#f2f2f2'],
        ['cake', 'Cake', i_cake, 1.8, 1.7, 1.8, 'cyl', '#ffd6e6', '#ff6fae'],
        ['jukebox', 'Jukebox', i_vinyl, 3.0, 5.2, 2.0, 'box', '#e74c3c', '#ffd23f'],
        ['coffeepot', 'Coffee Pot', i_bean, 1.1, 1.4, 0.9, 'cyl', '#4a2e1a', '#222222'],
        ['plates', 'Plate Stack', i_bowl, 1.4, 0.9, 1.4, 'cyl', '#f7f7f7', '#6ab0e8'],
    ]),
    ...cat('spooky', [
        ['candelabra', 'Candelabra', i_flame, 1.6, 2.4, 0.6, 'cyl', '#d9b24a', '#fff6d8'],
        ['coffin', 'Coffin', i_moon, 2.6, 1.6, 6.0, 'box', '#5a3a28', '#8e44ad'],
        ['armchair', 'Armchair', i_armchair, 3.2, 3.8, 3.0, 'box', '#8e2a4a', '#5a3a22'],
        ['gclock', 'Grandfather Clock', i_clock, 1.8, 7.0, 1.2, 'box', '#6b4426', '#f3e2b8'],
        ['pumpkin', "Jack-o'-Lantern", i_orange, 1.8, 1.7, 1.8, 'ball', '#ff8a1a', '#4c7a2e'],
        ['skull', 'Skull', i_skull, 0.9, 0.9, 1.0, 'ball', '#f2ead8', '#222222'],
        ['cauldron', 'Cauldron', i_steam, 2.6, 2.2, 2.6, 'cyl', '#2b2e35', '#6ee06a'],
        ['armour', 'Suit of Armour', i_shield, 2.2, 6.0, 1.4, 'box', '#b9c0c8', '#6b7480'],
        ['ghostchair', 'Covered Chair', i_ghost, 2.4, 3.6, 2.4, 'box', '#f4f1ea', '#dcd6c8'],
        ['piano', 'Piano', i_piano, 5.0, 4.4, 2.0, 'box', '#2b2228', '#f5f0e1'],
        ['gravestone', 'Gravestone', i_turret, 2.2, 2.8, 0.8, 'box', '#8f949a', '#6f747a'],
        ['potion', 'Potion', i_flask, 0.7, 1.3, 0.7, 'cyl', '#8e44ad', '#c8643c'],
        ['vase', 'Vase', i_tulip, 1.0, 2.0, 1.0, 'cyl', '#2e86de', '#f5f0e1'],
    ]),
    ...cat('market', [
        ['cart', 'Shopping Cart', i_cart, 2.4, 3.4, 3.8, 'box', '#c8ccd2', '#e74c3c'],
        ['basket', 'Shopping Basket', i_basket, 1.8, 1.0, 1.2, 'box', '#e74c3c', '#c8ccd2'],
        ['melon', 'Watermelon', i_slice, 1.7, 1.3, 1.3, 'ball', '#3a8c48', '#2f6b38'],
        ['cereal', 'Cereal Box', i_grains, 1.1, 1.6, 0.45, 'box', '#ffd23f', '#e74c3c'],
        ['can', 'Soup Can', i_jar, 0.6, 0.8, 0.6, 'cyl', '#e74c3c', '#c8ccd2'],
        ['milk', 'Milk', i_half, 0.8, 1.4, 0.8, 'box', '#f7f7f7', '#2e86de'],
        ['bread', 'Bread', i_toaster, 1.4, 0.7, 0.8, 'box', '#d9944a', '#b06a2a'],
        ['bananas', 'Bananas', i_cherries, 1.3, 0.5, 1.0, 'box', '#ffd23f', '#5a3a22'],
        ['soda', 'Soda Bottle', i_bottle, 0.6, 1.6, 0.6, 'cyl', '#2ecc71', '#e74c3c'],
        ['cheese', 'Cheese Wheel', i_cheese, 1.4, 0.7, 1.4, 'cyl', '#ffc93c', '#e0a020'],
        ['wetsign', 'Wet Floor Sign', i_warning, 1.4, 2.4, 1.2, 'box', '#ffd23f', '#222222'],
        ['eggs', 'Egg Box', i_egg, 1.4, 0.5, 0.7, 'box', '#c9b89a', '#f7f1e3'],
        ['detergent', 'Detergent', i_spray, 0.9, 1.4, 0.6, 'box', '#2e86de', '#ff7a1a'],
        ['veggies', 'Veggie Crate', i_carrot, 2.4, 1.4, 1.8, 'box', '#c58c52', '#e74c3c'],
    ]),
    ...cat('camp', [
        ['tent', 'Tent', i_tent, 5.0, 4.0, 5.6, 'cone', '#ff7a1a', '#c25a10'],
        ['log', 'Log', i_log, 4.6, 1.4, 1.4, 'box', '#8b5a2b', '#c58c52'],
        ['stump', 'Tree Stump', i_tree, 2.0, 1.6, 2.0, 'cyl', '#8b5a2b', '#e8c48a'],
        ['rock', 'Boulder', i_mountains, 3.0, 2.2, 2.6, 'ball', '#9a9a9a', '#7d7d7d'],
        ['bush', 'Bush', i_plant, 3.0, 2.6, 3.0, 'ball', '#3e9b4f', '#2f7a3c'],
        ['campfire', 'Campfire', i_campfire, 2.6, 1.6, 2.6, 'cone', '#ff7a1a', '#7a4b2a'],
        ['cooler', 'Cooler', i_snow, 2.4, 1.6, 1.4, 'box', '#2e86de', '#f7f7f7'],
        ['lantern', 'Lantern', i_pendant, 0.8, 1.5, 0.8, 'cyl', '#2b2e35', '#ffd23f'],
        ['backpack', 'Backpack', i_backpack, 1.4, 2.0, 0.9, 'box', '#27ae60', '#1e8449'],
        ['canoe', 'Canoe', i_boat, 7.0, 1.4, 1.8, 'box', '#d35400', '#a04000'],
        ['mushroom', 'Toadstool', i_umbrella, 1.4, 1.6, 1.4, 'cyl', '#e74c3c', '#f7f1e3'],
        ['bedroll', 'Bedroll', i_bed, 1.8, 0.9, 0.9, 'box', '#2e86de', '#c0392b'],
        ['trailsign', 'Trail Sign', i_signpost, 2.6, 4.2, 0.4, 'box', '#8b5a2b', '#f3e2b8'],
        ['firewood', 'Firewood', i_axe, 2.6, 1.4, 1.6, 'box', '#8b5a2b', '#c58c52'],
    ]),
    ...cat('pirate', [
        ['cannon', 'Cannon', i_bomb, 2.2, 2.0, 4.4, 'box', '#2b2e35', '#6b4426'],
        ['balls', 'Cannonballs', i_circles, 1.8, 1.2, 1.8, 'ball', '#2b2e35', '#222222'],
        ['chest', 'Treasure Chest', i_chest, 2.4, 2.0, 1.6, 'box', '#8b5a2b', '#ffcc33'],
        ['anchor', 'Anchor', i_anchor, 2.8, 3.8, 0.8, 'box', '#4a4f57', '#2b2e35'],
        ['rope', 'Rope Coil', i_spiral, 2.0, 0.8, 2.0, 'cyl', '#c8a66b', '#a8864b'],
        ['lifebuoy', 'Life Ring', i_buoy, 2.0, 2.0, 0.5, 'box', '#ffffff', '#e74c3c'],
        ['bucket', 'Bucket', i_bucket, 1.1, 1.2, 1.1, 'cyl', '#8b5a2b', '#5a5f66'],
        ['sack', 'Sack', i_bag, 1.6, 2.0, 1.2, 'box', '#d9c08a', '#8b5a2b'],
        ['bottle', 'Message in a Bottle', i_wine, 1.4, 0.5, 0.5, 'box', '#5fb878', '#f5f0e1'],
        ['helm', "Ship's Wheel", i_wheel, 2.6, 3.6, 1.0, 'box', '#8b5a2b', '#ffcc33'],
        ['parrot', 'Parrot', i_bird, 1.2, 3.2, 1.2, 'cyl', '#e74c3c', '#2e86de'],
        ['keg', 'Powder Keg', i_fire, 1.4, 1.6, 1.4, 'cyl', '#6b4426', '#2b2e35'],
    ]),
    ...cat('school', [
        ['desk', 'School Desk', i_desk, 2.8, 2.6, 2.0, 'box', '#c98d4e', '#3d7fd1'],
        ['globe', 'Globe', i_globe, 1.4, 2.0, 1.4, 'ball', '#3d8fe8', '#3a8c48'],
        ['trophy', 'Trophy', i_trophy, 1.0, 1.8, 0.7, 'cyl', '#ffcc33', '#6b4426'],
        ['bball', 'Basketball', i_bball, 1.0, 1.0, 1.0, 'ball', '#ff7a1a', '#222222'],
        ['microscope', 'Microscope', i_scope, 0.9, 1.5, 1.0, 'box', '#f2f2f2', '#2b2e35'],
        ['apple', 'Apple', i_leaf, 0.6, 0.75, 0.6, 'ball', '#d62d2d', '#4c7a2e'],
        ['abacus', 'Abacus', i_calc, 1.8, 1.4, 0.5, 'box', '#c98d4e', '#e74c3c'],
        ['pencils', 'Pencil Pot', i_pencil, 0.6, 1.1, 0.6, 'cyl', '#3d8fe8', '#ffd23f'],
        ['tray', 'Lunch Tray', i_fork, 1.8, 0.5, 1.3, 'box', '#6ab0e8', '#f7f7f7'],
        ['easel', 'Easel', i_palette, 2.2, 5.0, 2.0, 'box', '#c98d4e', '#ffffff'],
        ['bookcart', 'Book Cart', i_book, 3.2, 3.2, 1.6, 'box', '#c0392b', '#2e86de'],
        ['skeleton', 'Skeleton', i_bone, 1.6, 5.6, 1.0, 'box', '#f2ead8', '#6b4426'],
    ]),
    ...cat('office', [
        ['ochair', 'Office Chair', i_ochair, 2.0, 3.6, 2.0, 'box', '#2b2e35', '#c8ccd2'],
        ['watercooler', 'Water Cooler', i_drop, 1.4, 4.4, 1.4, 'cyl', '#f2f2f2', '#6ab0e8'],
        ['printer', 'Printer', i_printer, 2.4, 1.6, 1.8, 'box', '#d6d8db', '#2b2e35'],
        ['monitor', 'Computer', i_desktop, 1.8, 1.6, 0.9, 'box', '#2b2e35', '#7fdcff'],
        ['filing', 'Filing Cabinet', i_folders, 1.8, 4.2, 2.2, 'box', '#9aa3ad', '#c8ccd2'],
        ['desklamp', 'Desk Lamp', i_lamp, 0.9, 1.5, 1.0, 'cyl', '#3d8fe8', '#fff1b8'],
        ['coffeemaker', 'Coffee Machine', i_coffee, 1.3, 1.7, 1.2, 'box', '#2b2e35', '#c0392b'],
        ['phone', 'Desk Phone', i_phone, 1.0, 0.5, 0.9, 'box', '#2b2e35', '#9aa3ad'],
        ['server', 'Server Rack', i_drives, 2.2, 6.8, 2.6, 'box', '#2b2e35', '#2ecc71'],
        ['papers', 'Paper Stack', i_note, 1.1, 0.9, 0.8, 'box', '#f7f7f7', '#e8e1cf'],
        ['vending', 'Vending Machine', i_store, 3.2, 7.0, 2.6, 'box', '#c0392b', '#7fdcff'],
        ['ficus', 'Office Plant', i_potted, 1.6, 4.6, 1.6, 'cyl', '#3e9b4f', '#c8643c'],
        ['shredder', 'Shredder', i_scissors, 1.2, 1.8, 0.9, 'box', '#2b2e35', '#9aa3ad'],
    ]),
];

export const modelProp = (id: string): ModelProp | undefined => MODEL_PROPS.find((p) => p.id === id);
