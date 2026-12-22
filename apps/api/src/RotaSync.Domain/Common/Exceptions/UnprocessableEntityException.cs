namespace RotaSync.Domain.Common.Exceptions;

public class UnprocessableEntityException : DomainException
{
    public UnprocessableEntityException(string message) : base(message) { }
}
