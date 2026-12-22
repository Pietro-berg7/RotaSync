using FluentValidation;
using RotaSync.Application.Common.Abstractions.Authentication;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Features.Auth.DTOs;
using RotaSync.Application.Features.Users.DTOs;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Users.Entities;
using RotaSync.Domain.Users.Enums;
using RotaSync.Domain.Users.ValueObjects;

namespace RotaSync.Application.Features.Auth;

public sealed class AuthService(
    IUserRepository userRepository,
    IRefreshTokenRepository refreshTokenRepository,
    IUnitOfWork unitOfWork,
    IPasswordHasher passwordHasher,
    IJwtTokenService jwtTokenService,
    ICurrentUser currentUser,
    TimeProvider timeProvider,
    IValidator<LoginRequest> loginValidator,
    IValidator<RefreshTokenRequest> refreshValidator,
    IValidator<LogoutRequest> logoutValidator) : IAuthService
{
    private const string InvalidCredentialsMessage = "Invalid email or password.";
    private const string InvalidRefreshTokenMessage = "Invalid or expired refresh token.";
    private const string InvalidSessionMessage = "Session is no longer valid.";
    private static readonly TimeSpan RefreshTokenLifetime = TimeSpan.FromDays(7);

    public async Task<AuthResponse> LoginAsync(LoginRequest request, CancellationToken ct = default)
    {
        await loginValidator.ValidateAndThrowAsync(request, ct);

        var normalizedEmail = User.NormalizeEmail(request.Email);
        var user = await userRepository.GetByEmailAsync(normalizedEmail, ct);

        if (user is null || !user.IsActive || !passwordHasher.Verify(request.Password, user.PasswordHash))
        {
            throw new UnauthorizedException(InvalidCredentialsMessage);
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var familyId = Guid.NewGuid();
        var accessToken = jwtTokenService.GenerateAccessToken(user, out var expiresIn);
        var rawRefreshToken = jwtTokenService.GenerateRefreshToken();
        var tokenHash = jwtTokenService.HashToken(rawRefreshToken);

        var refreshToken = RefreshToken.Create(
            user.Id,
            familyId,
            tokenHash,
            now,
            now.Add(RefreshTokenLifetime),
            request.DeviceName);

        await refreshTokenRepository.AddAsync(refreshToken, ct);
        await unitOfWork.SaveChangesAsync(ct);

        return new AuthResponse(accessToken, rawRefreshToken, expiresIn, ToIdentityDto(user));
    }

    public async Task<AuthResponse> RefreshAsync(RefreshTokenRequest request, CancellationToken ct = default)
    {
        await refreshValidator.ValidateAndThrowAsync(request, ct);

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var tokenHash = jwtTokenService.HashToken(request.RefreshToken);

        var result = await unitOfWork.ExecuteInTransactionAsync<(AuthResponse? Response, bool Unauthorized)>(async tokenCt =>
        {
            var existingToken = await refreshTokenRepository.GetByTokenHashForUpdateAsync(tokenHash, tokenCt);

            if (existingToken is null)
            {
                return (null, true);
            }

            if (existingToken.IsRevoked)
            {
                await refreshTokenRepository.RevokeFamilyAsync(existingToken.FamilyId, now, tokenCt);
                await unitOfWork.SaveChangesAsync(tokenCt);
                return (null, true);
            }

            if (existingToken.IsExpired(now))
            {
                return (null, true);
            }

            var user = await userRepository.GetByIdAsync(existingToken.UserId, tokenCt);
            if (user is null || !user.IsActive)
            {
                await refreshTokenRepository.RevokeFamilyAsync(existingToken.FamilyId, now, tokenCt);
                await unitOfWork.SaveChangesAsync(tokenCt);
                return (null, true);
            }

            var accessToken = jwtTokenService.GenerateAccessToken(user, out var expiresIn);
            var newRawRefreshToken = jwtTokenService.GenerateRefreshToken();
            var newTokenHash = jwtTokenService.HashToken(newRawRefreshToken);

            existingToken.Revoke(now, newTokenHash);

            var nextToken = RefreshToken.Create(
                user.Id,
                existingToken.FamilyId,
                newTokenHash,
                now,
                now.Add(RefreshTokenLifetime),
                request.DeviceName ?? existingToken.DeviceName);

            await refreshTokenRepository.AddAsync(nextToken, tokenCt);
            await unitOfWork.SaveChangesAsync(tokenCt);

            return (new AuthResponse(accessToken, newRawRefreshToken, expiresIn, ToIdentityDto(user)), false);
        }, ct);

        if (result.Unauthorized || result.Response is null)
        {
            throw new UnauthorizedException(InvalidRefreshTokenMessage);
        }

        return result.Response;
    }

    public async Task LogoutAsync(LogoutRequest request, CancellationToken ct = default)
    {
        await logoutValidator.ValidateAndThrowAsync(request, ct);

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var tokenHash = jwtTokenService.HashToken(request.RefreshToken);
        var existingToken = await refreshTokenRepository.GetByTokenHashAsync(tokenHash, ct);

        if (existingToken is null || existingToken.IsRevoked)
        {
            return;
        }

        existingToken.Revoke(now);
        await unitOfWork.SaveChangesAsync(ct);
    }

    public async Task<UserIdentityDto> GetCurrentUserAsync(CancellationToken ct = default)
    {
        if (!currentUser.IsAuthenticated || currentUser.UserId is null)
        {
            throw new UnauthorizedException(InvalidSessionMessage);
        }

        var user = await userRepository.GetByIdAsync(currentUser.UserId.Value, ct);
        if (user is null || !user.IsActive)
        {
            throw new UnauthorizedException(InvalidSessionMessage);
        }

        return ToIdentityDto(user);
    }

    private static UserIdentityDto ToIdentityDto(User user) =>
        new(
            user.Id,
            user.Name,
            user.Email,
            user.Role.ToString(),
            UserPermissionsDto.FromDomain(
                user.Role == UserRole.Admin ? UserPermissions.FullAccess() : user.Permissions));
}
