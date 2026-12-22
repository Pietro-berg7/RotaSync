namespace RotaSync.Domain.Customers.Validation;

public static class BrazilianDocument
{
    private static readonly int[] CnpjFirstWeights = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    private static readonly int[] CnpjSecondWeights = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

    public static string Normalize(string? input)
    {
        if (string.IsNullOrWhiteSpace(input))
        {
            return string.Empty;
        }

        Span<char> buffer = input.Length <= 64 ? stackalloc char[input.Length] : new char[input.Length];
        var length = 0;

        foreach (var ch in input)
        {
            if (ch is '.' or '-' or '/' || char.IsWhiteSpace(ch))
            {
                continue;
            }

            buffer[length++] = ch;
        }

        return new string(buffer[..length]);
    }

    public static bool IsValid(string? input)
    {
        var normalized = Normalize(input);

        if (normalized.Length is not (11 or 14))
        {
            return false;
        }

        foreach (var ch in normalized)
        {
            if (ch is < '0' or > '9')
            {
                return false;
            }
        }

        if (AllDigitsEqual(normalized))
        {
            return false;
        }

        return normalized.Length == 11
            ? HasValidCpfCheckDigits(normalized)
            : HasValidCnpjCheckDigits(normalized);
    }

    private static bool AllDigitsEqual(string digits)
    {
        var first = digits[0];
        for (var i = 1; i < digits.Length; i++)
        {
            if (digits[i] != first)
            {
                return false;
            }
        }

        return true;
    }

    private static bool HasValidCpfCheckDigits(string digits)
    {
        var firstSum = 0;
        for (var i = 0; i < 9; i++)
        {
            firstSum += (digits[i] - '0') * (10 - i);
        }

        var firstCheck = ComputeMod11Digit(firstSum);
        if (digits[9] - '0' != firstCheck)
        {
            return false;
        }

        var secondSum = 0;
        for (var i = 0; i < 10; i++)
        {
            secondSum += (digits[i] - '0') * (11 - i);
        }

        var secondCheck = ComputeMod11Digit(secondSum);
        return digits[10] - '0' == secondCheck;
    }

    private static bool HasValidCnpjCheckDigits(string digits)
    {
        var firstSum = 0;
        for (var i = 0; i < 12; i++)
        {
            firstSum += (digits[i] - '0') * CnpjFirstWeights[i];
        }

        var firstCheck = ComputeMod11Digit(firstSum);
        if (digits[12] - '0' != firstCheck)
        {
            return false;
        }

        var secondSum = 0;
        for (var i = 0; i < 13; i++)
        {
            secondSum += (digits[i] - '0') * CnpjSecondWeights[i];
        }

        var secondCheck = ComputeMod11Digit(secondSum);
        return digits[13] - '0' == secondCheck;
    }

    private static int ComputeMod11Digit(int sum)
    {
        var remainder = sum % 11;
        return remainder < 2 ? 0 : 11 - remainder;
    }
}
