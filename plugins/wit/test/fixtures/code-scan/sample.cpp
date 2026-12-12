// C++ fixture: hand counts sit beside each row of the table in code-scan.test.ts.
#include <vector>

namespace geo {

template <typename T>
class Grid : public Base<T> {
public:
    Grid(int w, int h) : w_(w), h_{h}, cells_(w * h) {}

    ~Grid() override = default;

    T& at(int x, int y) const noexcept {
        return cells_[y * w_ + x];
    }

    void fill(std::vector<T>&& values, bool strict) {
        auto check = [&](const T& v) -> bool { return v != T{} || !strict; };
        for (auto&& v : values) {
            if (check(v) && strict) {
                try { push(v); } catch (const std::exception& e) { throw; }
            }
        }
        const char* raw = R"x(if (a) { while } )x";
    }
};

}  // namespace geo

int Grid<int>::size() const { return w_ * h_; }
