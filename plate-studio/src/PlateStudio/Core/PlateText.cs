using System.Text;

namespace PlateStudio.Core;

/// <summary>
/// تحويل النص المكتوب إلى أرقام وحروف اللوحة.
/// الحروف تُحفظ بالعربي بترتيب القراءة: الأول هو الأيمن على اللوحة.
/// الصف الإنجليزي يُكتب من اليسار، وكل حرف فيه تحت مقابله العربي، فيأتي ترتيبه معكوسًا.
/// </summary>
public static class PlateText
{
    public const int MaxDigits = 4, MaxLetters = 3;
    public const string Arabic = "ابحدرسصطعقكلمنهوى";
    public const string Latin = "ABJDRSXTEGKLZNHUV";

    public static string Digits(string? text)
    {
        var sb = new StringBuilder(MaxDigits);
        foreach (var c in text ?? "")
        {
            int d = c switch
            {
                >= '0' and <= '9' => c - '0',
                >= '٠' and <= '٩' => c - '٠',
                >= '۰' and <= '۹' => c - '۰',
                _ => -1,
            };
            if (d >= 0 && sb.Length < MaxDigits) sb.Append((char)('0' + d));
        }
        return sb.ToString();
    }

    public static string ArabicDigits(string digits) => string.Concat(digits.Select(c => (char)(c - '0' + '٠')));

    /// <summary>حرف اللوحة العربي المقابل لما كُتب، أو null إذا لم يكن من حروف اللوحات.</summary>
    public static char? Letter(char c)
    {
        c = c switch
        {
            'أ' or 'إ' or 'آ' or 'ٱ' => 'ا',
            'ي' or 'ئ' or 'ی' => 'ى',
            'ؤ' => 'و',
            'ة' or 'ۀ' or 'ہ' or 'ھ' => 'ه',
            'ک' or 'گ' => 'ك',
            _ => char.ToUpperInvariant(c),
        };
        if (Arabic.Contains(c)) return c;
        int i = Latin.IndexOf(c);
        return i < 0 ? null : Arabic[i];
    }

    public static string Letters(string? text, bool latinRow = false)
    {
        var found = (text ?? "").Select(Letter).OfType<char>().Take(MaxLetters);
        return string.Concat(latinRow ? found.Reverse() : found);
    }

    /// <summary>الصف الإنجليزي كما يظهر على اللوحة من اليسار إلى اليمين.</summary>
    public static string LatinRow(string letters) =>
        string.Concat(letters.Reverse().Select(c => Latin[Arabic.IndexOf(c)]));

    /// <summary>أول حرف كُتب وليس من حروف اللوحات السعودية.</summary>
    public static char? Rejected(string? text)
    {
        foreach (var c in text ?? "")
            if (char.IsLetter(c) && c != 'ـ' && Letter(c) is null) return c;
        return null;
    }
}
