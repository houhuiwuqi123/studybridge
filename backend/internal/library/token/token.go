// Package token 登录令牌（JWT，HS256）
package token

import (
	"context"
	"errors"
	"strconv"
	"time"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/golang-jwt/jwt/v5"
)

func secret(ctx context.Context) []byte {
	return []byte(g.Cfg().MustGet(ctx, "app.jwtSecret").String())
}

// Issue 给账号签发令牌，返回令牌和过期时间（Unix 秒）
func Issue(ctx context.Context, userID int64) (string, int64, error) {
	hours := g.Cfg().MustGet(ctx, "app.jwtHours", 12).Int()
	exp := time.Now().Add(time.Duration(hours) * time.Hour)
	t := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{
		Subject:   strconv.FormatInt(userID, 10),
		IssuedAt:  jwt.NewNumericDate(time.Now()),
		ExpiresAt: jwt.NewNumericDate(exp),
	})
	s, err := t.SignedString(secret(ctx))
	return s, exp.Unix(), err
}

// DeviceAudience 孩子端设备凭证的 aud：中间件见到它要去 kid_device 核对没被吊销
const DeviceAudience = "kid-device"

// IssueDevice 孩子端设备的长期凭证：代表孩子的账号，jti 对应 kid_device 的一行
func IssueDevice(ctx context.Context, userID int64, jti string, days int) (string, int64, error) {
	exp := time.Now().Add(time.Duration(days) * 24 * time.Hour)
	t := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{
		Subject:   strconv.FormatInt(userID, 10),
		ID:        jti,
		Audience:  jwt.ClaimStrings{DeviceAudience},
		IssuedAt:  jwt.NewNumericDate(time.Now()),
		ExpiresAt: jwt.NewNumericDate(exp),
	})
	s, err := t.SignedString(secret(ctx))
	return s, exp.Unix(), err
}

// Parse 校验令牌，返回账号 id
func Parse(ctx context.Context, s string) (int64, error) {
	uid, _, err := ParseFull(ctx, s)
	return uid, err
}

// ParseFull 校验令牌，返回账号 id；是设备凭证时 device 是它的 jti（否则为空）
func ParseFull(ctx context.Context, s string) (int64, string, error) {
	claims := &jwt.RegisteredClaims{}
	t, err := jwt.ParseWithClaims(s, claims, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, errors.New("bad signing method")
		}
		return secret(ctx), nil
	})
	if err != nil || !t.Valid {
		return 0, "", errors.New("invalid token")
	}
	uid, err := strconv.ParseInt(claims.Subject, 10, 64)
	if err != nil {
		return 0, "", err
	}
	for _, a := range claims.Audience {
		if a == DeviceAudience {
			if claims.ID == "" {
				return 0, "", errors.New("invalid token")
			}
			return uid, claims.ID, nil
		}
	}
	return uid, "", nil
}
