/** One stop on the medal road: `realm` opens once a player holds `medals` medals. */
export class RoadStep {
    constructor(readonly realm: string, readonly name: string, readonly medals: number) {}
}
