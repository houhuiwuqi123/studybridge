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

// Parse 校验令牌，返回账号 id
func Parse(ctx context.Context, s string) (int64, error) {
	claims := &jwt.RegisteredClaims{}
	t, err := jwt.ParseWithClaims(s, claims, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, errors.New("bad signing method")
		}
		return secret(ctx), nil
	})
	if err != nil || !t.Valid {
		return 0, errors.New("invalid token")
	}
	return strconv.ParseInt(claims.Subject, 10, 64)
}
