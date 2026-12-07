/** Tile size and tile types, shared by the world builder, layouts and renderer. */

export const T = 18; // logical pixels per tile (Kenney pixel tiles are 18px)

export enum Tile {
  Grass = 0,
  Wood = 1,
  Wall = 2,
  Carpet = 3,
  RoomFloor = 4,
  Stage = 5,
  Library = 6,
  Lobby = 7,
  Path = 8,
  Expo = 9, // convention hall carpet
}
