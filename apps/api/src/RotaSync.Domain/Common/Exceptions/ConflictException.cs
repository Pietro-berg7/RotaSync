namespace RotaSync.Domain.Common.Exceptions;

public class ConflictException : DomainException
{
    public string? Code { get; }

    public ConflictException(string message) : base(message) { }

    public ConflictException(string message, string? code) : base(message)
    {
        Code = code;
    }
}
