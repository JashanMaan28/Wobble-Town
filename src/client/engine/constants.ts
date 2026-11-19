// Humanoid numbers in studs (1 unit = 1 stud), tuned by hand in the old game. Keep them as they are.

/** walking speed, studs a second */
export const WALK = 16;
/** jump take-off speed */
export const JUMP = 50;
export const GRAV = 196.2;
/** the highest ledge you walk up without jumping (curbs, stairs) */
export const STEP = 1.2;
/** body radius and height for collisions */
export const RAD = 1.0;
export const HGT = 5.3;
/** how much faster sprinting is (hold Shift in town) */
export const SPRINT = 1.6;
/** sprint stamina: seconds of running from full, seconds to refill, pause before it refills */
export const STAMINA_RUN = 5;
export const STAMINA_REFILL = 3;
export const STAMINA_WAIT = 0.7;

/** the fixed simulation step */
export const STEP_DT = 1 / 60;
/** most fixed steps run in one frame before the sim gives up catching up */
export const MAX_STEPS = 6;
