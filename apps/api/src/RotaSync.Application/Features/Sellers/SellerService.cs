using FluentValidation;
using RotaSync.Application.Common.Abstractions.Authentication;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Common.Models;
using RotaSync.Application.Features.Sellers.DTOs;
using RotaSync.Application.Features.Users.DTOs;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Users.Entities;
using RotaSync.Domain.Users.Enums;

namespace RotaSync.Application.Features.Sellers;

public sealed class SellerService(
    IUserRepository userRepository,
    IRefreshTokenRepository refreshTokenRepository,
    IUnitOfWork unitOfWork,
    IPasswordHasher passwordHasher,
    TimeProvider timeProvider,
    IValidator<CreateSellerRequest> createValidator,
    IValidator<UpdateSellerRequest> updateValidator) : ISellerService
{
    public async Task<PagedResult<SellerDto>> GetPagedAsync(
        string? search,
        bool? onlyActive,
        int page,
        int pageSize,
        CancellationToken ct = default)
    {
        if (page < 1)
        {
            throw new DomainException("Page must be greater than or equal to 1.");
        }

        if (pageSize is < 1 or > 100)
        {
            throw new DomainException("PageSize must be between 1 and 100.");
        }

        var (items, totalCount) = await userRepository.GetSellersPagedAsync(search, onlyActive, page, pageSize, ct);
        var dtos = items.Select(ToDto).ToList();

        return new PagedResult<SellerDto>(dtos, page, pageSize, totalCount);
    }

    public async Task<SellerDto> GetByIdAsync(Guid id, CancellationToken ct = default)
    {
        var seller = await userRepository.GetSellerByIdAsync(id, ct)
            ?? throw new NotFoundException($"Seller '{id}' was not found.");

        return ToDto(seller);
    }

    public async Task<SellerDto> CreateAsync(CreateSellerRequest request, CancellationToken ct = default)
    {
        await createValidator.ValidateAndThrowAsync(request, ct);

        var normalizedEmail = User.NormalizeEmail(request.Email);
        if (await userRepository.ExistsByEmailAsync(normalizedEmail, excludeId: null, ct))
        {
            throw new ConflictException($"A user with email '{normalizedEmail}' already exists.");
        }

        var passwordHash = passwordHasher.Hash(request.Password);
        var seller = User.Create(request.Name, normalizedEmail, passwordHash, UserRole.Seller);

        await userRepository.AddAsync(seller, ct);
        await unitOfWork.SaveChangesAsync(ct);

        return ToDto(seller);
    }

    public async Task<SellerDto> UpdateAsync(Guid id, UpdateSellerRequest request, CancellationToken ct = default)
    {
        await updateValidator.ValidateAndThrowAsync(request, ct);

        var seller = await userRepository.GetSellerByIdAsync(id, ct)
            ?? throw new NotFoundException($"Seller '{id}' was not found.");

        var normalizedEmail = User.NormalizeEmail(request.Email);
        if (await userRepository.ExistsByEmailAsync(normalizedEmail, excludeId: id, ct))
        {
            throw new ConflictException($"A user with email '{normalizedEmail}' already exists.");
        }

        seller.UpdateProfile(request.Name, normalizedEmail, request.IsActive);

        if (!string.IsNullOrWhiteSpace(request.Password))
        {
            var passwordHash = passwordHasher.Hash(request.Password);
            seller.UpdatePasswordHash(passwordHash);
        }

        if (!request.IsActive)
        {
            var now = timeProvider.GetUtcNow().UtcDateTime;
            await refreshTokenRepository.RevokeAllByUserIdAsync(seller.Id, now, ct);
        }

        if (request.Permissions is not null)
        {
            seller.UpdatePermissions(request.Permissions.ToDomain());
        }

        await unitOfWork.SaveChangesAsync(ct);

        return ToDto(seller);
    }

    public async Task DeleteAsync(Guid id, CancellationToken ct = default)
    {
        var seller = await userRepository.GetSellerByIdAsync(id, ct)
            ?? throw new NotFoundException($"Seller '{id}' was not found.");

        var now = timeProvider.GetUtcNow().UtcDateTime;
        seller.MarkAsDeleted(now);
        await refreshTokenRepository.RevokeAllByUserIdAsync(seller.Id, now, ct);
        await unitOfWork.SaveChangesAsync(ct);
    }

    internal static SellerDto ToDto(User user) =>
        new(
            user.Id,
            user.Name,
            user.Email,
            user.IsActive,
            user.CreatedAt,
            user.UpdatedAt,
            UserPermissionsDto.FromDomain(user.Permissions));
}
