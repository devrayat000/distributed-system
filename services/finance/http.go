package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"time"
)

// ctxKey is a private type so no other package can collide with these keys.
// The previous code used bare strings, which any middleware could overwrite.
type ctxKey int

const (
	ctxOrgID ctxKey = iota
	ctxUserID
	ctxRole
)

func orgID(r *http.Request) string {
	v, _ := r.Context().Value(ctxOrgID).(string)
	return v
}

// tenantMiddleware enforces PROJECT_SPEC.md 4.3 at the service edge.
//
// In normal traffic Traefik has already stripped whatever X-Organization-Id
// the client sent and rewritten it from the verified org_id JWT claim, so the
// header is trustworthy precisely because the gateway put it there. Background
// workers hold no session, so they present the shared internal token instead
// -- a path that is never routed publicly.
func (s *server) tenantMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		org := r.Header.Get("X-Organization-Id")
		if org == "" {
			writeError(w, http.StatusUnauthorized, "UNAUTHENTICATED", "missing X-Organization-Id")
			return
		}

		ctx := context.WithValue(r.Context(), ctxOrgID, org)
		ctx = context.WithValue(ctx, ctxUserID, r.Header.Get("X-User-Id"))
		ctx = context.WithValue(ctx, ctxRole, r.Header.Get("X-Organization-Role"))
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// requireWrite blocks read-only roles from mutating stock.
func (s *server) requireWrite(next http.Handler) http.Handler {
	allowed := map[string]bool{"admin": true, "accountant": true}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
			next.ServeHTTP(w, r)
			return
		}

		if r.Header.Get("X-Internal-Token") == s.cfg.internalToken {
			next.ServeHTTP(w, r)
			return
		}

		role, _ := r.Context().Value(ctxRole).(string)
		if role != "" && !allowed[role] {
			writeError(w, http.StatusForbidden, "FORBIDDEN",
				fmt.Sprintf("role %s cannot modify financial records", role))
			return
		}
		next.ServeHTTP(w, r)
	})
}

// -----------------------------------------------------------------------------
// Response helpers
// -----------------------------------------------------------------------------

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]string{"error": message, "code": code})
}

func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	if err := json.NewDecoder(r.Body).Decode(dst); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON body: "+err.Error())
		return false
	}
	return true
}

// -----------------------------------------------------------------------------
// Query helpers
// -----------------------------------------------------------------------------

func pagination(r *http.Request) (limit, offset int) {
	limit, offset = 50, 0
	if v, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && v > 0 && v <= 500 {
		limit = v
	}
	if v, err := strconv.Atoi(r.URL.Query().Get("offset")); err == nil && v >= 0 {
		offset = v
	}
	return
}

func newID(prefix string) string {
	return fmt.Sprintf("%s_%d%s", prefix, time.Now().UnixNano(), randSuffix())
}

// decodeOptionalJSON tolerates an empty body, for endpoints where "no body"
// is a meaningful request -- POST /invoices/{id}/pay means "settle it in full".
func decodeOptionalJSON(r *http.Request, dst any) error {
	if r.Body == nil {
		return nil
	}
	if err := json.NewDecoder(r.Body).Decode(dst); err != nil && err != io.EOF {
		return err
	}
	return nil
}
