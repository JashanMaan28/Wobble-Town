// The .NET exception types the C# Core throws, so callers and tests can tell the kinds of failure apart.

/** A bad argument (C# ArgumentException). */
export class ArgumentError extends Error {
    override name = 'ArgumentError';
}

/** An argument outside its allowed range (C# ArgumentOutOfRangeException, which is also an ArgumentException). */
export class ArgumentOutOfRangeError extends ArgumentError {
    override name = 'ArgumentOutOfRangeError';
}

/** The call isn't allowed in the current state, such as an illegal move (C# InvalidOperationException). */
export class InvalidOperationError extends Error {
    override name = 'InvalidOperationError';
}

/** Game data that parsed but makes no sense (C# InvalidDataException). */
export class InvalidDataError extends Error {
    override name = 'InvalidDataError';
}

/** An unknown id was looked up (C# KeyNotFoundException). */
export class KeyNotFoundError extends Error {
    override name = 'KeyNotFoundError';
}

/** JSON that couldn't be read into the expected shape (C# System.Text.Json.JsonException). */
export class JsonError extends Error {
    override name = 'JsonError';
}
