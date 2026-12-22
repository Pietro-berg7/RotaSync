using FluentAssertions;
using RotaSync.Domain.Common.Entities;
using RotaSync.Domain.Common.Exceptions;

namespace RotaSync.Domain.UnitTests.Common;

public class EntityAndExceptionsTests
{
    private sealed class SampleSoftDeletableEntity : SoftDeletableEntity;

    [Fact]
    public void SoftDeletableEntity_ShouldInitializeWithNonEmptyIdAndNotDeleted()
    {
        var entity = new SampleSoftDeletableEntity();

        entity.Id.Should().NotBe(Guid.Empty);
        entity.IsDeleted.Should().BeFalse();
    }

    [Fact]
    public void MarkAsDeleted_ShouldSetIsDeletedAndUpdatedAt()
    {
        var entity = new SampleSoftDeletableEntity();
        var deletedAt = new DateTime(2026, 12, 21, 18, 0, 0, DateTimeKind.Utc);

        entity.MarkAsDeleted(deletedAt);

        entity.IsDeleted.Should().BeTrue();
        entity.UpdatedAt.Should().Be(deletedAt);
    }

    [Fact]
    public void SetAuditTimestamps_ShouldSetCreatedAtOnlyWhenNew()
    {
        var entity = new SampleSoftDeletableEntity();
        var createdAt = new DateTime(2026, 12, 21, 10, 0, 0, DateTimeKind.Utc);
        var updatedAt = new DateTime(2026, 12, 21, 12, 0, 0, DateTimeKind.Utc);

        entity.SetAuditTimestamps(createdAt, isNew: true);
        entity.SetAuditTimestamps(updatedAt, isNew: false);

        entity.CreatedAt.Should().Be(createdAt);
        entity.UpdatedAt.Should().Be(updatedAt);
    }

    [Fact]
    public void DomainExceptions_ShouldPreserveMessageAndHierarchy()
    {
        var domain = new DomainException("Invalid rule");
        var notFound = new NotFoundException("Item not found");
        var conflict = new ConflictException("Duplicate key");
        var forbidden = new ForbiddenException("Access denied");

        domain.Message.Should().Be("Invalid rule");
        notFound.Should().BeAssignableTo<DomainException>().Which.Message.Should().Be("Item not found");
        conflict.Should().BeAssignableTo<DomainException>().Which.Message.Should().Be("Duplicate key");
        forbidden.Should().BeAssignableTo<DomainException>().Which.Message.Should().Be("Access denied");
    }
}
